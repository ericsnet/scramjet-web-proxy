import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { getUser } from "./auth.js";
import { featureExpiresAt, grantFeature, revokeFeature } from "./features.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const SHOP_DIR = path.join(DATA_DIR, "shop");
const SHOP_IMAGES_DIR = path.join(DATA_DIR, "shop-images");
const PRODUCTS_FILE = path.join(DATA_DIR, "shop-products.json");
const PURCHASES_FILE = path.join(DATA_DIR, "shop-purchases.json");
const DOWNLOADS_FILE = path.join(DATA_DIR, "shop-downloads.json");

fs.mkdirSync(SHOP_DIR, { recursive: true, mode: 0o700 });
fs.mkdirSync(SHOP_IMAGES_DIR, { recursive: true, mode: 0o700 });

let productsDb = { products: [] };
let purchasesDb = { purchases: [] };
let downloadsDb = { downloads: {} };

function loadJson(file, fallback) {
	try {
		if (!fs.existsSync(file)) return fallback;
		const data = JSON.parse(fs.readFileSync(file, "utf8"));
		return data && typeof data === "object" ? data : fallback;
	} catch {
		return fallback;
	}
}

function saveJson(file, data) {
	fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
	const tmp = `${file}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
	fs.renameSync(tmp, file);
}

function load() {
	productsDb = loadJson(PRODUCTS_FILE, { products: [] });
	purchasesDb = loadJson(PURCHASES_FILE, { purchases: [] });
	downloadsDb = loadJson(DOWNLOADS_FILE, { downloads: {} });
	if (!Array.isArray(productsDb.products)) productsDb.products = [];
	if (!Array.isArray(purchasesDb.purchases)) purchasesDb.purchases = [];
	if (!downloadsDb.downloads || typeof downloadsDb.downloads !== "object") downloadsDb.downloads = {};
	let changed = false;
	for (const product of productsDb.products) {
		if (!product.token) {
			product.token = crypto.randomBytes(12).toString("base64url");
			changed = true;
		}
	}
	if (changed) saveProducts();
}

function saveProducts() { saveJson(PRODUCTS_FILE, productsDb); }
function savePurchases() { saveJson(PURCHASES_FILE, purchasesDb); }
function saveDownloads() { saveJson(DOWNLOADS_FILE, downloadsDb); }

function clean(value, max = 200) {
	return String(value ?? "").trim().slice(0, max);
}

function safeFileName(name) {
	return String(name || "archivo")
		.replace(/[^\w.\- ()]/g, "")
		.trim()
		.slice(0, 120) || "archivo";
}

function detectImageExtension(filePath) {
	let buffer;
	try {
		buffer = fs.readFileSync(filePath).subarray(0, 12);
	} catch {
		return "";
	}
	if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ".png";
	if (buffer[0] === 0xff && buffer[1] === 0xd8) return ".jpg";
	if (buffer.subarray(0, 6).toString() === "GIF89a" || buffer.subarray(0, 6).toString() === "GIF87a") return ".gif";
	if (buffer.subarray(0, 4).toString() === "RIFF" && buffer.subarray(8, 12).toString() === "WEBP") return ".webp";
	return "";
}

export function productImagePath(product) {
	if (!product?.imagePath) return "";
	const root = path.resolve(SHOP_IMAGES_DIR);
	const file = path.resolve(root, product.imagePath);
	if (!file.startsWith(`${root}${path.sep}`)) return "";
	return file;
}

export function listProducts({ includeInactive = false } = {}) {
	return productsDb.products
		.filter((product) => includeInactive || product.active !== false)
		.map((product) => ({ ...product }));
}

export function getProduct(id) {
	return productsDb.products.find((product) => product.id === String(id || "")) || null;
}

export function getProductByToken(token) {
	const wanted = String(token || "");
	return productsDb.products.find((product) => product.token === wanted || product.id === wanted) || null;
}

export function productToken(product) {
	return String(product?.token || product?.id || "");
}

export function createProduct(input = {}, file = null, image = null) {
	const title = clean(input.title, 120);
	if (!title) return { error: "invalid-title" };
	const type = input.type === "file" ? "file" : "service";
	const seller = clean(input.seller || input.createdBy, 64);
	if (!seller || !getUser(seller)) return { error: "invalid-seller" };
	const createdBy = clean(input.createdBy, 64);
	if (!createdBy || !getUser(createdBy)) return { error: "invalid-creator" };
	const price = Math.max(0, Number(input.price) || 0);
	const description = clean(input.description, 2000);
	const category = clean(input.category, 60) || "general";
	let featureKey = clean(input.featureKey, 60);
	const creator = getUser(createdBy);
	const isCreator = creator?.role === "creator" || (Array.isArray(creator?.roles) && creator.roles.includes("creator")) || creator?.role === "admin";
	if (!isCreator) {
		featureKey = "";
		if (input.type === "feature") input.type = "service";
	}
	const now = new Date().toISOString();
	const id = crypto.randomBytes(8).toString("hex");

	let fileName = "";
	let filePath = "";
	let fileSize = 0;
	if (type === "file") {
		if (!file?.path) return { error: "file-required" };
		const ext = path.extname(String(file.originalname || "")).replace(/[^a-z0-9.]/gi, "").slice(0, 10);
		const storedName = `${crypto.randomUUID()}${ext || ""}`;
		const target = path.join(SHOP_DIR, storedName);
		try {
			fs.renameSync(file.path, target);
		} catch {
			try {
				fs.copyFileSync(file.path, target);
				fs.rmSync(file.path, { force: true });
			} catch {
				return { error: "store" };
			}
		}
		fileName = safeFileName(file.originalname || storedName);
		filePath = storedName;
		fileSize = Number(file.size) || 0;
	}

	let imagePath = "";
	let imageSize = 0;
	if (image?.path) {
		const ext = detectImageExtension(image.path);
		if (!ext) {
			try { fs.rmSync(image.path, { force: true }); } catch {}
		} else if ((Number(image.size) || 0) > 5 * 1024 * 1024) {
			try { fs.rmSync(image.path, { force: true }); } catch {}
			return { error: "image-too-large" };
		} else {
			const storedName = `${crypto.randomUUID()}${ext}`;
			const target = path.join(SHOP_IMAGES_DIR, storedName);
			try {
				fs.renameSync(image.path, target);
			} catch {
				try {
					fs.copyFileSync(image.path, target);
					fs.rmSync(image.path, { force: true });
				} catch {
					try { fs.rmSync(image.path, { force: true }); } catch {}
				}
			}
			imagePath = storedName;
			imageSize = Number(image.size) || 0;
		}
	}

	const product = {
		id,
		token: crypto.randomBytes(12).toString("base64url"),
		title,
		description,
		price,
		category,
		featureKey,
		subscriptionMonths: Math.max(0, Math.floor(Number(input.subscriptionMonths) || 0)),
		movieIndividual: Boolean(input.movieIndividual),
		type,
		fileName,
		filePath,
		fileSize,
		imagePath,
		imageSize,
		seller,
		createdBy,
		active: input.active !== false && input.active !== "0" && input.active !== "false",
		comments: [],
		createdAt: now,
		updatedAt: now,
	};
	productsDb.products.unshift(product);
	saveProducts();
	return { product: { ...product } };
}

export function updateProduct(id, patch = {}) {
	const product = getProduct(id);
	if (!product) return { error: "notfound" };
	if (patch.title !== undefined) {
		const title = clean(patch.title, 120);
		if (!title) return { error: "invalid-title" };
		product.title = title;
	}
	if (patch.description !== undefined) product.description = clean(patch.description, 2000);
	if (patch.price !== undefined) product.price = Math.max(0, Number(patch.price) || 0);
	if (patch.category !== undefined) product.category = clean(patch.category, 60) || "general";
	if (patch.featureKey !== undefined) product.featureKey = clean(patch.featureKey, 60);
	if (patch.subscriptionMonths !== undefined) {
		product.subscriptionMonths = Math.max(0, Math.floor(Number(patch.subscriptionMonths) || 0));
	}
	if (patch.active !== undefined) {
		product.active = patch.active === true || patch.active === "1" || patch.active === "on";
	}
	if (patch.seller !== undefined) {
		const seller = clean(patch.seller, 64);
		if (!seller || !getUser(seller)) return { error: "invalid-seller" };
		product.seller = seller;
	}
	product.updatedAt = new Date().toISOString();
	saveProducts();
	return { product: { ...product } };
}

export function deleteProduct(id) {
	const index = productsDb.products.findIndex((product) => product.id === String(id || ""));
	if (index < 0) return { error: "notfound" };
	const [removed] = productsDb.products.splice(index, 1);
	if (removed.filePath) {
		try {
			fs.rmSync(path.join(SHOP_DIR, removed.filePath), { force: true });
		} catch {}
	}
	if (removed.imagePath) {
		try {
			fs.rmSync(path.join(SHOP_IMAGES_DIR, removed.imagePath), { force: true });
		} catch {}
	}
	saveProducts();
	return { ok: true };
}

export function addComment(productId, username, text) {
	const product = getProduct(productId);
	if (!product) return { error: "notfound" };
	const cleanText = clean(text, 1000);
	if (!cleanText) return { error: "empty" };
	const comment = {
		id: crypto.randomBytes(6).toString("hex"),
		username: String(username || "").slice(0, 64),
		text: cleanText,
		at: new Date().toISOString(),
	};
	product.comments = Array.isArray(product.comments) ? product.comments : [];
	product.comments.push(comment);
	product.updatedAt = new Date().toISOString();
	saveProducts();
	return { comment };
}

export function createPurchase(productId, buyer, metadata = {}) {
	const product = getProduct(productId);
	if (!product || product.active === false) return { error: "notfound" };
	const cleanBuyer = String(buyer || "").slice(0, 64);
	if (!cleanBuyer || !getUser(cleanBuyer)) return { error: "invalid-buyer" };
	if (cleanBuyer === String(product.seller || "").toLowerCase()) return { error: "self" };
	const now = new Date().toISOString();
	const purchase = {
		id: crypto.randomBytes(8).toString("hex"),
		productId: product.id,
		productTitle: product.title,
		price: product.price,
		type: product.type,
		buyer: cleanBuyer,
		seller: product.seller,
		status: "pending",
		createdAt: now,
		paidAt: null,
		deliveredAt: null,
		downloadToken: null,
		deliveryMessage: "",
		movieSlug: clean(metadata.movieSlug || "", 160),
		movieTitle: clean(metadata.movieTitle || "", 200),
	};
	purchasesDb.purchases.unshift(purchase);
	savePurchases();
	return { purchase: { ...purchase } };
}

export function setPurchaseChannel(id, channelId) {
	const purchase = getPurchase(id);
	if (!purchase) return { error: "notfound" };
	purchase.channelId = String(channelId || "");
	savePurchases();
	return { purchase: { ...purchase } };
}

export function getPurchase(id) {
	return purchasesDb.purchases.find((purchase) => purchase.id === String(id || "")) || null;
}

export function listPurchases(username) {
	const wanted = String(username || "").toLowerCase();
	return purchasesDb.purchases
		.filter((purchase) => String(purchase.buyer || "").toLowerCase() === wanted || String(purchase.seller || "").toLowerCase() === wanted)
		.map((purchase) => ({ ...purchase }));
}

export function cancelPurchase(purchaseId, actor) {
	const purchase = getPurchase(purchaseId);
	if (!purchase) return { error: "notfound" };
	const actorName = String(actor || "").toLowerCase();
	const isBuyer = actorName === String(purchase.buyer || "").toLowerCase();
	const isSeller = actorName === String(purchase.seller || "").toLowerCase();
	if (!isBuyer && !isSeller) return { error: "forbidden" };
	const product = getProduct(purchase.productId);
	const featureKey = product?.featureKey;
	purchasesDb.purchases = purchasesDb.purchases.filter((item) => item.id !== purchase.id);
	for (const [token, entry] of Object.entries(downloadsDb.downloads)) {
		if (entry.purchaseId === purchase.id) delete downloadsDb.downloads[token];
	}
	savePurchases();
	saveDownloads();
	if (featureKey && (purchase.status === "delivered" || purchase.featureGranted)) {
		const stillHas = purchasesDb.purchases.some((item) => {
			if (item.buyer !== purchase.buyer || item.status !== "delivered") return false;
			const other = getProduct(item.productId);
			return other?.featureKey === featureKey;
		});
		if (!stillHas) revokeFeature(purchase.buyer, featureKey, actor);
	}
	revokeMoviePurchaseRightsIfUnused(purchase, actor);
	return { ok: true, purchase: { ...purchase } };
}

export function findMovieIndividualProduct() {
	return productsDb.products.find((product) => product.movieIndividual && product.active !== false) || null;
}

function movieRightKeys(slug) {
	const cleanSlug = clean(slug, 160);
	if (!cleanSlug) return [];
	return [`movie_download:${cleanSlug}`, `movie_store:${cleanSlug}`];
}

function grantMoviePurchaseRights(purchase, actor) {
	const product = getProduct(purchase.productId);
	if (!product?.movieIndividual || !purchase.movieSlug) return;
	for (const key of movieRightKeys(purchase.movieSlug)) {
		grantFeature(purchase.buyer, key, actor);
	}
}

function revokeMoviePurchaseRightsIfUnused(purchase, actor) {
	const product = getProduct(purchase.productId);
	if (!product?.movieIndividual || !purchase.movieSlug) return;
	const wantedBuyer = String(purchase.buyer || "").toLowerCase();
	const wantedSlug = String(purchase.movieSlug || "").toLowerCase();
	const stillHas = purchasesDb.purchases.some(
		(item) =>
			item.id !== purchase.id &&
			String(item.buyer || "").toLowerCase() === wantedBuyer &&
			String(item.movieSlug || "").toLowerCase() === wantedSlug &&
			item.status === "delivered",
	);
	if (stillHas) return;
	for (const key of movieRightKeys(purchase.movieSlug)) {
		revokeFeature(purchase.buyer, key, actor);
	}
}

function addNaturalMonths(date, months) {
	const result = new Date(date.getTime());
	const day = result.getDate();
	result.setMonth(result.getMonth() + months);
	// Si el mes destino no tiene ese día, Date.setMonth desborda; ajustar al último día.
	if (result.getDate() < day) result.setDate(0);
	return result;
}

function applyProductFeature(purchase, product, actor) {
	if (!product?.featureKey) return;
	const months = Math.max(0, Math.floor(Number(product.subscriptionMonths) || 0));
	if (months > 0) {
		if (purchase.featureGranted) return;
		const current = featureExpiresAt(purchase.buyer, product.featureKey);
		const currentMs = current ? new Date(current).getTime() : 0;
		const base = new Date(Math.max(Date.now(), Number.isFinite(currentMs) ? currentMs : 0));
		const expiresAt = addNaturalMonths(base, months).toISOString();
		grantFeature(purchase.buyer, product.featureKey, actor, expiresAt);
		purchase.featureGranted = true;
		purchase.featureExpiresAt = expiresAt;
		savePurchases();
		return;
	}
	grantFeature(purchase.buyer, product.featureKey, actor);
}

export function markPaid(purchaseId, actor) {
	const purchase = getPurchase(purchaseId);
	if (!purchase) return { error: "notfound" };
	const actorName = String(actor || "").toLowerCase();
	if (actorName !== String(purchase.seller || "").toLowerCase()) return { error: "forbidden" };
	if (purchase.status === "delivered") return { error: "already" };
	purchase.status = "paid";
	purchase.paidAt = new Date().toISOString();
	savePurchases();
	const featureProduct = getProduct(purchase.productId);
	if (featureProduct?.featureKey) applyProductFeature(purchase, featureProduct, actor);
	grantMoviePurchaseRights(purchase, actor);
	return { purchase: { ...purchase } };
}

export function deliverPurchase(purchaseId, actor, message = "") {
	const purchase = getPurchase(purchaseId);
	if (!purchase) return { error: "notfound" };
	const actorName = String(actor || "").toLowerCase();
	if (actorName !== String(purchase.seller || "").toLowerCase()) return { error: "forbidden" };
	if (purchase.status === "pending") {
		purchase.status = "paid";
		purchase.paidAt = new Date().toISOString();
	}
	const product = getProduct(purchase.productId);
	let downloadToken = null;
	let deliveryMessage = clean(message, 1000);
	if (product?.type === "file" && product.filePath) {
		downloadToken = crypto.randomBytes(24).toString("base64url");
		downloadsDb.downloads[downloadToken] = {
			purchaseId: purchase.id,
			filePath: product.filePath,
			fileName: product.fileName,
			createdAt: new Date().toISOString(),
			expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
			used: false,
		};
		saveDownloads();
		deliveryMessage = deliveryMessage || `Archivo listo: ${product.fileName}`;
	}
	purchase.status = "delivered";
	purchase.deliveredAt = new Date().toISOString();
	purchase.downloadToken = downloadToken;
	purchase.deliveryMessage = deliveryMessage;
	savePurchases();
	const featureProduct = getProduct(purchase.productId);
	if (featureProduct?.featureKey) applyProductFeature(purchase, featureProduct, actor);
	grantMoviePurchaseRights(purchase, actor);
	return { purchase: { ...purchase }, downloadToken, deliveryMessage };
}

export function getDownload(token) {
	const entry = downloadsDb.downloads[String(token || "")];
	if (!entry) return { error: "notfound" };
	if (entry.used) return { error: "used" };
	if (new Date(entry.expiresAt).getTime() <= Date.now()) return { error: "expired" };
	const filePath = path.join(SHOP_DIR, entry.filePath);
	if (!fs.existsSync(filePath)) return { error: "missing" };
	return {
		filePath,
		fileName: entry.fileName,
		purchaseId: entry.purchaseId,
	};
}

export function markDownloadUsed(token) {
	const entry = downloadsDb.downloads[String(token || "")];
	if (!entry) return;
	entry.used = true;
	saveDownloads();
}

export function formatPrice(value) {
	const n = Number(value) || 0;
	return n === 0 ? "Gratis" : `${n.toFixed(2)} €`;
}

load();
setInterval(() => {
	let changed = false;
	const now = Date.now();
	for (const [token, entry] of Object.entries(downloadsDb.downloads)) {
		if (entry.used) continue;
		if (new Date(entry.expiresAt).getTime() <= now) {
			delete downloadsDb.downloads[token];
			changed = true;
		}
	}
	if (changed) saveDownloads();
}, 60 * 60 * 1000).unref();