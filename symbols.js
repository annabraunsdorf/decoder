/**
 * Decoder — Symbol definitions, key generation, and digit sequence logic.
 *
 * 9 abstract geometric symbols rendered as SVG paths.
 * Each symbol is visually distinct at 24px+ size and avoids
 * resemblance to letters, numbers, or culturally loaded icons.
 */

var Symbols = (function () {

  // SVG symbols — each is a function returning an SVG string at a given size
  var SYMBOL_DEFS = [
    // 0: Diamond (◆)
    function (s) {
      var h = s / 2;
      return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24"><polygon points="12,2 22,12 12,22 2,12" fill="currentColor"/></svg>';
    },
    // 1: Triangle (▲)
    function (s) {
      return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24"><polygon points="12,3 22,21 2,21" fill="currentColor"/></svg>';
    },
    // 2: Circle (○)
    function (s) {
      return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.5" fill="none"/></svg>';
    },
    // 3: Cross (✕)
    function (s) {
      return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24"><line x1="4" y1="4" x2="20" y2="20" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><line x1="20" y1="4" x2="4" y2="20" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>';
    },
    // 4: Double horizontal bar (═)
    function (s) {
      return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24"><line x1="3" y1="9" x2="21" y2="9" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><line x1="3" y1="15" x2="21" y2="15" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>';
    },
    // 5: Chevron up (∧)
    function (s) {
      return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24"><polyline points="4,18 12,6 20,18" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    },
    // 6: Squared U / horseshoe (⊓)
    function (s) {
      return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24"><path d="M4,20 L4,6 L20,6 L20,20" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    },
    // 7: Right angle (⌐)
    function (s) {
      return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24"><path d="M4,6 L20,6 L20,20" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    },
    // 8: Circle with plus (⊕)
    function (s) {
      return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2" fill="none"/><line x1="12" y1="5" x2="12" y2="19" stroke="currentColor" stroke-width="2"/><line x1="5" y1="12" x2="19" y2="12" stroke="currentColor" stroke-width="2"/></svg>';
    }
  ];

  /**
   * Render a symbol SVG string by index.
   */
  function renderSymbol(index, size) {
    size = size || 24;
    if (index < 0 || index >= SYMBOL_DEFS.length) return '';
    return SYMBOL_DEFS[index](size);
  }

  /**
   * Generate a random mapping of digits to symbols for a session.
   * Returns an array where index = digit-1, value = symbol index.
   * e.g., [4, 2, 7, 0, 8, 1, 6, 3, 5] means digit 1 → symbol 4, digit 2 → symbol 2, etc.
   */
  function generateMapping() {
    var indices = [];
    for (var i = 0; i < 9; i++) indices.push(i);
    // Fisher-Yates shuffle
    for (var j = indices.length - 1; j > 0; j--) {
      var k = Math.floor(Math.random() * (j + 1));
      var temp = indices[j];
      indices[j] = indices[k];
      indices[k] = temp;
    }
    return indices;
  }

  /**
   * Generate a shuffled button order for symbol buttons.
   * This order is DIFFERENT from the key order and stays fixed across trials/rounds.
   * count: number of digits (4 for practice, 6 for R1, 9 for R2/R3)
   * mapping: the digit→symbol mapping array
   * Returns array of symbol indices in button display order.
   *
   * IMPORTANT: The returned array contains exactly the symbols for digits 1..count,
   * guaranteeing every possible correct answer has a corresponding button.
   */
  function generateButtonOrder(count, mapping) {
    // Collect the exact symbol indices for digits 1 through count
    var symbols = [];
    for (var d = 0; d < count; d++) {
      symbols.push(mapping[d]);
    }
    // Fisher-Yates shuffle, retry if identical to key order
    var shuffled;
    var attempts = 0;
    do {
      shuffled = symbols.slice();
      for (var i = shuffled.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var temp = shuffled[i];
        shuffled[i] = shuffled[j];
        shuffled[j] = temp;
      }
      attempts++;
    } while (arraysEqual(shuffled, symbols) && attempts < 20);
    return shuffled;
  }

  function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  /**
   * Generate a pseudo-random digit sequence.
   * Each digit 1–maxDigit appears with roughly equal frequency.
   * No digit appears more than twice in a row.
   */
  function generateDigitSequence(length, maxDigit) {
    var sequence = [];
    var counts = {};
    for (var d = 1; d <= maxDigit; d++) counts[d] = 0;
    var targetPer = Math.ceil(length / maxDigit);

    for (var i = 0; i < length; i++) {
      var candidates = [];
      for (var d2 = 1; d2 <= maxDigit; d2++) {
        if (counts[d2] >= targetPer + 1) continue;
        // No more than 2 in a row
        if (sequence.length >= 2 &&
            sequence[sequence.length - 1] === d2 &&
            sequence[sequence.length - 2] === d2) continue;
        candidates.push(d2);
      }
      if (candidates.length === 0) {
        // Fallback: allow any digit that doesn't triple
        for (var d3 = 1; d3 <= maxDigit; d3++) {
          if (sequence.length >= 2 &&
              sequence[sequence.length - 1] === d3 &&
              sequence[sequence.length - 2] === d3) continue;
          candidates.push(d3);
        }
      }
      var pick = candidates[Math.floor(Math.random() * candidates.length)];
      sequence.push(pick);
      counts[pick]++;
    }
    return sequence;
  }

  return {
    renderSymbol: renderSymbol,
    generateMapping: generateMapping,
    generateButtonOrder: generateButtonOrder,
    generateDigitSequence: generateDigitSequence,
    SYMBOL_COUNT: SYMBOL_DEFS.length
  };
})();
