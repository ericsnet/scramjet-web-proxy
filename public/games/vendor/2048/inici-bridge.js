(function () {
	if (window.parent === window) return;
	var original = GameManager.prototype.actuate;
	GameManager.prototype.actuate = function () {
		var result = original.apply(this, arguments);
		if ((this.over || this.won) && this.score > 0 && this.score !== this.__iniciLastScore) {
			this.__iniciLastScore = this.score;
			try {
				window.parent.postMessage(
					{
						type: "inici-score",
						value: this.score,
						meta: { won: !!this.won, best: this.storageManager.getBestScore() }
					},
					"*"
				);
			} catch {}
		}
		return result;
	};
})();
