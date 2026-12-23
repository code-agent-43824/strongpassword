import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  PRESETS,
  buildGoalPassword,
  characterGroups,
  estimateCrackYears,
  estimateEntropy,
  estimateGoalLetterEntropy,
  generatePassword,
  goalStem,
  normalizeOptions,
  strengthLabel
} from "../src/password-core.js";

function sequenceRandom() {
  let value = 0;
  return (max) => {
    value = (value + 7) % max;
    return value;
  };
}

describe("password core", () => {
  it("normalizes length bounds", () => {
    assert.equal(normalizeOptions({ length: 3 }).length, 8);
    assert.equal(normalizeOptions({ length: 100 }).length, 64);
  });

  it("requires at least one character group", () => {
    assert.throws(() => characterGroups({
      lower: false,
      upper: false,
      digits: false,
      symbols: false
    }), { code: "no_character_groups" });
  });

  it("generates requested length and selected groups", () => {
    const password = generatePassword({
      length: 20,
      lower: true,
      upper: true,
      digits: true,
      symbols: true
    }, sequenceRandom());

    assert.equal(password.length, 20);
    assert.match(password, /[a-z]/);
    assert.match(password, /[A-Z]/);
    assert.match(password, /[2-9]/);
    assert.match(password, /[!@#$%^&*()\-_=+\[\]{}:,.?]/);
  });

  it("never offers look-alike characters", () => {
    const pool = characterGroups({ symbols: true }).join("");

    assert.doesNotMatch(pool, /[ilo0IO1|`'";~<>\\/]/);
  });

  it("estimates stronger entropy for longer passwords", () => {
    const shortEntropy = estimateEntropy("A2b!A2b!", { length: 8 });
    const longEntropy = estimateEntropy("A2b!A2b!A2b!A2b!", { length: 16 });

    assert.ok(longEntropy > shortEntropy);
    assert.equal(strengthLabel(140), "excellent");
  });

  it("builds a compatible goal stem from Russian text", () => {
    assert.equal(goalStem("  звонить маме каждую неделю  "), "ZvonitMameKazhduyuNedelyu");
  });

  it("counts goal text letter by letter under the explicit brute-force model", () => {
    assert.equal(Math.round(estimateGoalLetterEntropy("abcdefghij")), 47);
    assert.equal(Math.round(estimateGoalLetterEntropy("абвгдежзий")), 50);
  });

  it("keeps a sufficiently long goal convenient without a suffix", () => {
    const result = buildGoalPassword(
      "звонить маме каждую неделю",
      { targetBits: PRESETS.finance.targetBits },
      sequenceRandom()
    );

    assert.equal(result.password, "ZvonitMameKazhduyuNedelyu");
    assert.equal(result.suffixEntropy, 0);
    assert.equal(result.additionalLetters, 0);
  });

  it("adds grouped random digits and symbols only when letters are insufficient", () => {
    const result = buildGoalPassword(
      "спорт",
      { targetBits: PRESETS.finance.targetBits },
      sequenceRandom()
    );
    const [stem, suffix] = result.password.split("-");

    assert.equal(stem, "Sport");
    assert.match(suffix, /^[2-9]+[!@#$%&*?]+$/);
    assert.ok(result.digitCount > 0);
    assert.ok(result.symbolCount > 0);
    assert.ok(result.totalEntropy >= PRESETS.finance.targetBits);
    assert.ok(result.additionalLetters > 0);
  });

  it("maps purpose profiles to years rather than astronomical targets", () => {
    const profiles = Object.values(PRESETS);

    assert.ok(estimateCrackYears(PRESETS.disposable.targetBits) >= 1.5);
    assert.ok(estimateCrackYears(PRESETS.social.targetBits) >= 3);
    assert.ok(estimateCrackYears(PRESETS.recovery.targetBits) >= 100);
    assert.deepEqual(
      profiles.map(({ targetBits }) => targetBits),
      [60, 61, 62, 63, 64, 65, 65.5, 66]
    );
    assert.deepEqual(profiles.map(({ level }) => level), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.deepEqual(profiles.map(({ length }) => length), [10, 12, 12, 14, 14, 16, 18, 22]);
    assert.deepEqual(
      profiles.map(({ symbols }) => symbols),
      [true, false, true, false, true, false, true, false]
    );
  });

  it("keeps fractional goal thresholds distinct across purpose profiles", () => {
    const goal = "abcdefghijklmn";
    const server = buildGoalPassword(goal, { targetBits: PRESETS.server.targetBits });
    const recovery = buildGoalPassword(goal, { targetBits: PRESETS.recovery.targetBits });

    assert.equal(server.targetBits, 65.5);
    assert.equal(recovery.targetBits, 66);
    assert.equal(server.password, "Abcdefghijklmn");
    assert.notEqual(recovery.password, server.password);
    assert.ok(recovery.suffixEntropy > 0);
  });

  it("rejects empty or unsupported goal text", () => {
    assert.throws(() => goalStem("   "), { code: "goal_required" });
    assert.throws(() => goalStem("🎯✨"), { code: "goal_unsupported" });
  });

  it("spells other Cyrillic alphabets and accented Latin letters instead of dropping them", () => {
    assert.equal(goalStem("їжак і єнот ґанок"), "YizhakIYenotGanok");
    assert.equal(goalStem("ўсё добра"), "UseDobra");
    assert.equal(goalStem("қазақ әліппесі"), "KazakAlippesi");
    assert.equal(goalStem("љубав и њива"), "LjubavINjiva");
    assert.equal(goalStem("café crème brûlée"), "CafeCremeBrulee");
    assert.equal(goalStem("straße groß"), "StrasseGross");
    assert.equal(goalStem("İstanbul ılık"), "IstanbulIlik");
    assert.equal(goalStem("Ærø Łódź"), "AeroLodz");
    assert.equal(goalStem("ёлка й"), "ElkaY");
  });

  it("refuses a letter it cannot spell rather than splitting the word around it", () => {
    assert.throws(() => goalStem("Москва 北京"), { code: "goal_unsupported" });
    assert.throws(() => goalStem("Αθήνα"), { code: "goal_unsupported" });
  });

  it("counts transliterated letters in the source estimate", () => {
    assert.equal(Math.round(estimateGoalLetterEntropy("crème")), Math.round(5 * Math.log2(26)));
    assert.equal(Math.round(estimateGoalLetterEntropy("ґанок")), Math.round(5 * Math.log2(26)));
  });
});
