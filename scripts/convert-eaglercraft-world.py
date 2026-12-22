#!/usr/bin/env python3
"""Convierte un snapshot de Eaglercraft (level0/*.dat) a un mundo Anvil de Paper."""
import base64
import collections
import gzip
import io
import json
import os
import shutil
import struct
import sys
import time

TAG_END = 0
TAG_BYTE = 1
TAG_SHORT = 2
TAG_INT = 3
TAG_LONG = 4
TAG_FLOAT = 5
TAG_DOUBLE = 6
TAG_BYTE_ARRAY = 7
TAG_STRING = 8
TAG_LIST = 9
TAG_COMPOUND = 10
TAG_INT_ARRAY = 11


class NbtError(Exception):
    pass


MAX_DECOMPRESSED_BYTES = 256 * 1024 * 1024
MAX_NBT_DEPTH = 64
MAX_NBT_ELEMENTS = 1000000
MAX_NBT_COUNT = 1000000
MAX_NBT_STRING_BYTES = 1000000


class Reader:
    def __init__(self, data):
        self.data = data
        self.pos = 0
        self.elements = 0

    def count_element(self):
        self.elements += 1
        if self.elements > MAX_NBT_ELEMENTS:
            raise NbtError("demasiados elementos NBT")

    def take(self, count):
        if count < 0:
            raise NbtError("longitud negativa")
        value = self.data[self.pos:self.pos + count]
        if len(value) < count:
            raise NbtError("EOF")
        self.pos += count
        return value

    def u8(self):
        return self.take(1)[0]

    def i16(self):
        return struct.unpack(">h", self.take(2))[0]

    def i32(self):
        return struct.unpack(">i", self.take(4))[0]

    def i64(self):
        return struct.unpack(">q", self.take(8))[0]

    def f32(self):
        return struct.unpack(">f", self.take(4))[0]

    def f64(self):
        return struct.unpack(">d", self.take(8))[0]

    def text(self):
        length = self.i16()
        if length < 0 or length > MAX_NBT_STRING_BYTES:
            raise NbtError("cadena NBT demasiado larga")
        return self.take(length).decode("utf-8", "replace")

    def payload(self, tag, depth=0):
        if depth > MAX_NBT_DEPTH:
            raise NbtError("profundidad NBT excesiva")
        self.count_element()
        if tag == TAG_BYTE:
            return self.take(1)[0]
        if tag == TAG_SHORT:
            return self.i16()
        if tag == TAG_INT:
            return self.i32()
        if tag == TAG_LONG:
            return self.i64()
        if tag == TAG_FLOAT:
            return self.f32()
        if tag == TAG_DOUBLE:
            return self.f64()
        if tag == TAG_BYTE_ARRAY:
            count = self.i32()
            if count < 0 or count > MAX_NBT_COUNT * 16:
                raise NbtError("byte array NBT demasiado grande")
            self.count_element()
            return self.take(count)
        if tag == TAG_STRING:
            return self.text()
        if tag == TAG_LIST:
            item = self.u8()
            count = self.i32()
            if count < 0 or count > MAX_NBT_COUNT:
                raise NbtError("lista NBT demasiado grande")
            out = []
            for _ in range(count):
                out.append(self.payload(item, depth + 1))
            return out
        if tag == TAG_COMPOUND:
            out = {}
            while True:
                item = self.u8()
                if item == TAG_END:
                    return out
                self.count_element()
                name = self.text()
                out[name] = self.payload(item, depth + 1)
        if tag == TAG_INT_ARRAY:
            count = self.i32()
            if count < 0 or count > MAX_NBT_COUNT:
                raise NbtError("int array NBT demasiado grande")
            out = []
            for _ in range(count):
                self.count_element()
                out.append(self.i32())
            return out
        raise NbtError("tag %s" % tag)


def parse_nbt(data):
    reader = Reader(data)
    tag = reader.u8()
    if tag != TAG_COMPOUND:
        raise NbtError("root no es compound")
    reader.text()
    return reader.payload(tag)


def decompress_capped(data):
    out = bytearray()
    with gzip.GzipFile(fileobj=io.BytesIO(data)) as handle:
        while True:
            chunk = handle.read(1024 * 1024)
            if not chunk:
                break
            out.extend(chunk)
            if len(out) > MAX_DECOMPRESSED_BYTES:
                raise NbtError("chunk descomprimido demasiado grande")
    return bytes(out)


def decode_value(value):
    data = value.get("data") if isinstance(value, dict) else None
    if not isinstance(data, dict) or data.get("$") != "arraybuffer":
        return None
    try:
        return base64.b64decode(data.get("v", ""))
    except Exception:
        return None


def main():
    if len(sys.argv) < 3:
        print("uso: convert-eaglercraft-world.py <snapshot.json> <mundo-salida>", file=sys.stderr)
        return 2
    snapshot_path = sys.argv[1]
    output_dir = os.path.realpath(sys.argv[2])
    requested_world = sys.argv[3].strip() if len(sys.argv) > 3 else ""
    with open(snapshot_path, "r", encoding="utf-8") as handle:
        snapshot = json.load(handle)

    records = []
    for store in snapshot.get("stores", []):
        records.extend(store.get("records", []))

    prefixes = collections.Counter()
    for record in records:
        key = record.get("key")
        if not isinstance(key, list) or not key:
            continue
        path = str(key[0])
        if path.startswith("worlds/") and path.count("/") >= 2:
            prefixes["/".join(path.split("/")[:2])] += 1
    if not prefixes:
        print("el snapshot no contiene mundos", file=sys.stderr)
        return 1
    if requested_world:
        world_prefix = "worlds/" + requested_world
        if world_prefix not in prefixes:
            print("el mundo solicitado no existe en el snapshot: " + requested_world, file=sys.stderr)
            return 1
    else:
        world_prefix = prefixes.most_common(1)[0][0]
    world_name = world_prefix.split("/", 1)[1]
    print("mundo:", world_name)

    staging = output_dir + ".tmp"
    shutil.rmtree(staging, ignore_errors=True)
    os.makedirs(os.path.join(staging, "region"), exist_ok=True)
    os.makedirs(os.path.join(staging, "data"), exist_ok=True)
    staging_real = os.path.realpath(staging)

    chunks = []
    for record in records:
        key = record.get("key")
        if not isinstance(key, list) or not key:
            continue
        path = str(key[0])
        if not path.startswith(world_prefix + "/"):
            continue
        value = decode_value(record.get("value") or {})
        if value is None:
            continue
        relative = path[len(world_prefix) + 1:]
        if relative == "level.dat":
            with open(os.path.join(staging, "level.dat"), "wb") as handle:
                handle.write(value)
        elif relative.startswith("data/") and relative.endswith(".dat"):
            target = os.path.realpath(os.path.join(staging_real, relative))
            if os.path.commonpath([target, staging_real]) != staging_real:
                print("ruta fuera de staging omitida", relative, file=sys.stderr)
                continue
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(target, "wb") as handle:
                handle.write(value)
        elif relative.startswith("level0/") and relative.endswith(".dat"):
            try:
                raw = decompress_capped(value)
                nbt = parse_nbt(raw)
                level = nbt.get("Level") if isinstance(nbt, dict) else None
                x = level.get("xPos") if isinstance(level, dict) else None
                z = level.get("zPos") if isinstance(level, dict) else None
                if isinstance(x, int) and isinstance(z, int):
                    chunks.append((x, z, value))
            except Exception as exc:
                print("chunk omitido", relative, exc, file=sys.stderr)

    if not chunks:
        print("no se encontraron chunks convertibles", file=sys.stderr)
        return 1
    if not os.path.exists(os.path.join(staging, "level.dat")):
        print("falta level.dat", file=sys.stderr)
        return 1

    regions = collections.defaultdict(list)
    for x, z, compressed in chunks:
        regions[(x // 32, z // 32)].append((x, z, compressed))
    for (region_x, region_z), items in regions.items():
        header = bytearray(8192)
        payload = bytearray()
        sector = 2
        for x, z, compressed in items:
            local_x = x % 32
            local_z = z % 32
            index = local_x + local_z * 32
            length = len(compressed) + 1
            sectors = (length + 4095) // 4096
            if sectors > 255 or sector >= 0x1000000:
                raise SystemExit("region demasiado grande")
            header[index * 4:index * 4 + 4] = bytes(
                [(sector >> 16) & 0xFF, (sector >> 8) & 0xFF, sector & 0xFF, sectors]
            )
            header[4096 + index * 4:4096 + index * 4 + 4] = struct.pack(">i", int(time.time()))
            payload += struct.pack(">i", length) + b"\x01" + compressed
            payload += b"\x00" * (sectors * 4096 - 5 - len(compressed))
            sector += sectors
        path = os.path.join(staging, "region", "r.%s.%s.mca" % (region_x, region_z))
        with open(path, "wb") as handle:
            handle.write(header)
            handle.write(payload)

    shutil.rmtree(output_dir, ignore_errors=True)
    os.replace(staging, output_dir)
    print("chunks:", len(chunks), "regiones:", len(regions), "salida:", output_dir)
    return 0


if __name__ == "__main__":
    sys.exit(main())
