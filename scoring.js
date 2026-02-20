/**
 * Decoder — Scoring algorithm, results generation, and style classification.
 *
 * Round structure:
 *   Round 1: 6 pairs, 30 items, 35s max — Core Speed
 *   Round 2: 9 pairs, 40 items, 50s max — Expanded Key
 *   Round 3: 9 pairs, 30 items, 50s max, key hidden — Incidental Learning
 */

var Scoring = (function () {

  // --- Tunable constants ---
  var PAR_AVG_RESPONSE = [2.0, 2.5, 3.0]; // seconds per item par
  var ROUND_WEIGHTS = [0.20, 0.30, 0.50];
  var MAX_ITEMS = [30, 40, 30];
  var MAX_TIMES = [35, 50, 50];

  var ROUND_LABELS = [
    {
      short: 'Core Speed',
      rule: '6 pairs, key visible',
      detail: 'This round measures your baseline processing speed with a manageable cognitive load. The 6-pair key is small enough to scan quickly, isolating raw speed over memory. It reflects how fast you can match visual information to a reference under straightforward conditions.'
    },
    {
      short: 'Expanded Key',
      rule: '9 pairs, key visible',
      detail: 'With 9 pairs instead of 6, the visual search demand increases significantly. Your eyes have to scan a larger key, and your working memory is taxed more heavily. Users who began memorizing pairings in Round 1 will be faster on familiar pairs \u2014 which is itself a data point.'
    },
    {
      short: 'Incidental Learning',
      rule: '9 pairs, key hidden',
      detail: 'This round reveals how many pairings your brain absorbed during Rounds 1 and 2 without being told to memorize them. Fewer peeks at the key means stronger incidental memory \u2014 a validated marker of memory function used clinically to distinguish healthy aging from early cognitive decline.'
    }
  ];

  /**
   * Compute score for a single round.
   * R1/R2: items_completed * accuracy_rate * speed_bonus
   * R3: same * memory_multiplier
   */
  function roundScore(round, roundIndex) {
    var items = round.itemsCompleted;
    if (items === 0) return 0;

    var accuracyRate = round.correctFirstTap / items;
    var actualAvg = round.totalTime / items;
    var par = PAR_AVG_RESPONSE[roundIndex];
    var speedBonus = Math.max(0.5, Math.min(1.5, par / actualAvg));

    var score = items * accuracyRate * speedBonus;

    // Round 3: memory multiplier
    if (roundIndex === 2) {
      var peekFreeRate = items > 0 ? round.peekFreeItems / items : 0;
      var memoryMultiplier = 1.0 + (0.5 * peekFreeRate);
      score *= memoryMultiplier;
    }

    return score;
  }

  /**
   * Normalize raw scores to 0-100 composite.
   */
  function finalScore(rounds) {
    // Calculate theoretical max per round for normalization
    // Max = maxItems * 1.0 accuracy * 1.5 speed_bonus (* 1.5 memory for R3)
    var maxScores = [
      MAX_ITEMS[0] * 1.0 * 1.5,
      MAX_ITEMS[1] * 1.0 * 1.5,
      MAX_ITEMS[2] * 1.0 * 1.5 * 1.5
    ];

    var weighted = 0;
    for (var i = 0; i < rounds.length; i++) {
      var rs = roundScore(rounds[i], i);
      var normalized = Math.min(100, (rs / maxScores[i]) * 100);
      weighted += normalized * ROUND_WEIGHTS[i];
    }
    return Math.round(Math.max(0, Math.min(100, weighted)));
  }

  /**
   * Classify decoding style.
   */
  function classifyStyle(rounds) {
    var r1 = rounds[0];
    var r2 = rounds[1];
    var r3 = rounds[2];

    var r1Acc = r1.itemsCompleted > 0 ? r1.correctFirstTap / r1.itemsCompleted : 0;
    var r2Acc = r2.itemsCompleted > 0 ? r2.correctFirstTap / r2.itemsCompleted : 0;
    var r3Acc = r3.itemsCompleted > 0 ? r3.correctFirstTap / r3.itemsCompleted : 0;

    var r1Avg = r1.itemsCompleted > 0 ? r1.totalTime / r1.itemsCompleted : 99;
    var r2Avg = r2.itemsCompleted > 0 ? r2.totalTime / r2.itemsCompleted : 99;
    var r3Avg = r3.itemsCompleted > 0 ? r3.totalTime / r3.itemsCompleted : 99;

    var totalErrors = r1.errors + r2.errors + r3.errors;
    var peekCount = r3.peekCount || 0;
    var peekFreeRate = r3.itemsCompleted > 0 ? r3.peekFreeItems / r3.itemsCompleted : 0;

    var fast = r1Avg < 2.0 && r2Avg < 2.5;
    var accurate = r1Acc >= 0.9 && r2Acc >= 0.85;
    var lowPeeks = peekCount <= 3;
    var highPeeks = peekCount >= 10;

    // Key-Dependent: strong R1/R2, big R3 drop
    if (r1Acc >= 0.85 && r2Acc >= 0.8 && highPeeks && r3Avg > r2Avg * 1.5) {
      return {
        label: 'The Key-Dependent Processor',
        description: 'Strong in Rounds 1 and 2 when the key was visible, but significant slowdown and high peek count in Round 3. Your processing speed is solid, but incidental learning didn\u2019t kick in \u2014 the pairings didn\u2019t stick to memory during the earlier rounds. In daily life, you may rely on external references (notes, checklists, looking things up) rather than internalizing patterns.'
      };
    }

    // Pattern Absorber: low peeks regardless of speed
    if (lowPeeks && r3.itemsCompleted >= 15 && peekFreeRate >= 0.8) {
      return {
        label: 'The Pattern Absorber',
        description: 'You quietly memorized the pairings during the earlier rounds without being told to \u2014 that\u2019s incidental learning at work, and it\u2019s a strong signal of memory function. In daily life, you\u2019re the person who absorbs routines and patterns without conscious effort, who remembers the way to a restaurant after going once.'
      };
    }

    // Quick Decoder: fast, accurate, low peeks
    if (fast && accurate && lowPeeks) {
      return {
        label: 'The Quick Decoder',
        description: 'Fast and accurate across all rounds with minimal peeking. Processing speed and incidental learning are both strong. In daily life, you pick up new systems and interfaces quickly, remember patterns without trying, and process information in real time with ease.'
      };
    }

    // Effortful Learner: improves across rounds, high early peeks that drop
    var r3FirstHalfPeeks = r3.earlyPeeks || peekCount;
    var improving = r3Avg < r2Avg * 1.2 && r3Acc >= r2Acc * 0.9;
    if (peekCount >= 5 && improving && r1Avg > 2.0) {
      return {
        label: 'The Effortful Learner',
        description: 'Your performance improved across rounds as you actively worked to memorize the key. You started slower but built momentum through deliberate effort. In daily life, you benefit from repetition and intentional study \u2014 you learn well, it just takes conscious effort rather than happening automatically.'
      };
    }

    // Speed-First: fast but error-prone
    if (fast && totalErrors > 6) {
      return {
        label: 'The Speed-First Matcher',
        description: 'Fast but error-prone, especially as the task got harder. You prioritize momentum over accuracy. In daily life, you move quickly through tasks but may occasionally click the wrong thing or miss a detail in a rush.'
      };
    }

    // Steady Scanner: moderate speed, high accuracy
    return {
      label: 'The Steady Scanner',
      description: 'Moderate speed with high accuracy and careful scanning. You prefer to verify before committing. In daily life, you\u2019re thorough and precise \u2014 you may not be the fastest, but you rarely make mistakes and prefer to look things up rather than guess.'
    };
  }

  /**
   * Generate summary paragraph.
   */
  function generateSummary(rounds, score) {
    var parts = [];
    var r1 = rounds[0];
    var r2 = rounds[1];
    var r3 = rounds[2];

    if (score >= 75) {
      parts.push('Strong performance across all three rounds.');
    } else if (score >= 55) {
      parts.push('Solid performance with some areas showing more challenge than others.');
    } else if (score >= 35) {
      parts.push('You completed all three rounds, with the task getting noticeably harder as the rules changed.');
    } else {
      parts.push('This was a challenging test \u2014 the combination of speed, accuracy, and memory is demanding.');
    }

    var r1Avg = r1.itemsCompleted > 0 ? r1.totalTime / r1.itemsCompleted : 99;
    var r2Avg = r2.itemsCompleted > 0 ? r2.totalTime / r2.itemsCompleted : 99;
    if (r2Avg < r1Avg * 1.15) {
      parts.push('Your speed held up well as the key expanded from 6 to 9 pairs.');
    } else if (r2Avg > r1Avg * 1.4) {
      parts.push('The larger key in Round 2 noticeably slowed things down, which is common \u2014 more pairs means more visual scanning.');
    }

    var peekCount = r3.peekCount || 0;
    if (peekCount === 0) {
      parts.push('Impressively, you never needed to peek at the key in Round 3 \u2014 you had the pairings memorized.');
    } else if (peekCount <= 3) {
      parts.push('When the key was hidden, you remembered most pairings \u2014 only a few required a reminder.');
    } else if (peekCount >= 10) {
      parts.push('The hidden key in Round 3 was challenging \u2014 you relied on peeking frequently to find the right matches.');
    }

    return parts.join(' ');
  }

  /**
   * Generate everyday analogy.
   */
  function generateAnalogy(score) {
    if (score >= 75) {
      return 'This is similar to how quickly you can learn a new app interface, process new information in a meeting, or pick up a coworker\u2019s name after hearing it once \u2014 and whether the patterns you encounter start to stick without deliberate effort.';
    }
    if (score >= 50) {
      return 'Think of it like navigating a new city: you can follow a map (the key) efficiently, and some landmarks (pairings) are starting to stick, but you\u2019d still pull out directions for the trickier routes.';
    }
    return 'It\u2019s like learning a new phone layout or software interface \u2014 it takes repeated exposure before the button positions become automatic rather than something you have to actively look up each time.';
  }

  /**
   * Generate round interpretation note.
   */
  function generateInterpretation(rounds) {
    var r1 = rounds[0];
    var r2 = rounds[1];
    var r3 = rounds[2];

    var r1Avg = r1.itemsCompleted > 0 ? r1.totalTime / r1.itemsCompleted : 99;
    var r2Avg = r2.itemsCompleted > 0 ? r2.totalTime / r2.itemsCompleted : 99;
    var peekCount = r3.peekCount || 0;

    if (r2Avg < r1Avg * 1.1) {
      return 'Your speed barely changed between 6 and 9 pairs \u2014 you adapted to the larger key quickly.';
    }

    if (peekCount <= 2 && r3.itemsCompleted >= 20) {
      var peekNote = peekCount === 0 ? 'You never peeked in Round 3' : 'You only peeked ' + peekCount + ' time' + (peekCount > 1 ? 's' : '') + ' in Round 3';
      return peekNote + ' \u2014 the pairings had been quietly absorbed during the earlier rounds.';
    }

    if (r2.errors > r1.errors * 2 && r1.errors > 0) {
      return 'Errors increased in Round 2, suggesting the larger key created more visual confusion.';
    }

    if (peekCount >= 8) {
      return 'The hidden key in Round 3 was the biggest challenge \u2014 frequent peeking suggests the pairings hadn\u2019t fully transferred to memory during the earlier rounds.';
    }

    return 'Your performance shifted across rounds as the demands changed, reflecting the different skills each round targets.';
  }

  /**
   * Generate round highlights.
   */
  function roundHighlights(rounds) {
    var highlights = [];
    for (var i = 0; i < rounds.length; i++) {
      var notes = [];
      var r = rounds[i];
      var acc = r.itemsCompleted > 0 ? r.correctFirstTap / r.itemsCompleted : 0;
      var avg = r.itemsCompleted > 0 ? r.totalTime / r.itemsCompleted : 99;

      if (acc >= 0.95) notes.push('Excellent accuracy');
      else if (acc >= 0.85) notes.push('Good accuracy');
      else if (acc < 0.7) notes.push('Many errors');

      if (avg <= PAR_AVG_RESPONSE[i] * 0.8) notes.push('Very fast');
      else if (avg <= PAR_AVG_RESPONSE[i]) notes.push('Under par');
      else if (avg > PAR_AVG_RESPONSE[i] * 1.5) notes.push('Slow');

      if (r.itemsCompleted >= MAX_ITEMS[i]) notes.push('All items completed');

      if (i === 2) {
        var peeks = r.peekCount || 0;
        if (peeks === 0) notes.push('Zero peeks');
        else if (peeks <= 3) notes.push(peeks + ' peek' + (peeks > 1 ? 's' : ''));
        else notes.push(peeks + ' peeks');
      }

      highlights.push(notes.length > 0 ? notes.join(' \u00B7 ') : '');
    }
    return highlights;
  }

  /**
   * Generate personalized suggestions.
   */
  function generateSuggestions(rounds, score) {
    var suggestions = [];
    var r1 = rounds[0];
    var r2 = rounds[1];
    var r3 = rounds[2];
    var peekCount = r3.peekCount || 0;
    var peekFreeRate = r3.itemsCompleted > 0 ? r3.peekFreeItems / r3.itemsCompleted : 0;

    var r1Avg = r1.itemsCompleted > 0 ? r1.totalTime / r1.itemsCompleted : 99;
    var r2Avg = r2.itemsCompleted > 0 ? r2.totalTime / r2.itemsCompleted : 99;
    var r3Avg = r3.itemsCompleted > 0 ? r3.totalTime / r3.itemsCompleted : 99;

    // High peek count (weak incidental learning)
    if (peekCount >= 8) {
      suggestions.push('Your brain processed the pairings quickly but didn\u2019t lock them into memory. Try this in daily life: when you encounter a new piece of information (a name, a code, a number), pause for one second and repeat it silently. That brief intentional rehearsal can bridge the gap between seeing something and remembering it.');
    }

    // Speed dropped significantly R1 → R2
    if (r2Avg > r1Avg * 1.4) {
      suggestions.push('Adding 3 more pairs to the key noticeably slowed you down. This tells us that your visual scanning efficiency is sensitive to the amount of information on screen. In daily life, you might benefit from reducing visual clutter when you need to focus \u2014 close extra browser tabs, simplify your workspace, or use one app at a time.');
    }

    // Fast R3 with low peeks (strong pattern)
    if (r3Avg < PAR_AVG_RESPONSE[2] && peekFreeRate >= 0.8) {
      suggestions.push('You internalized the pairings without being told to \u2014 that\u2019s incidental learning at work, and it\u2019s a strong signal. To build on this, trust your pattern recognition in daily life. When something \u201Cfeels\u201D right \u2014 a direction, a name, a fact \u2014 your implicit memory may be more reliable than you think.');
    }

    // High errors overall
    var totalErrors = r1.errors + r2.errors + r3.errors;
    if (totalErrors > 8) {
      suggestions.push('Some pairings tripped you up more than others. This often happens when two symbols look similar or when a digit-symbol pairing doesn\u2019t feel \u201Cintuitive.\u201D In real-world terms, this is like mixing up similar-looking app icons or confusing two coworkers\u2019 names. The fix is the same: slow down for an extra beat on the ones that feel uncertain.');
    }

    // General for lower scores
    if (score < 50 && suggestions.length < 2) {
      suggestions.push('Processing speed and pattern recognition both improve with practice. Activities that require quick visual matching \u2014 like card-matching games, learning to read music, or even sorting physical objects by category \u2014 exercise the same cognitive muscles this test measures.');
    }

    // High score encouragement
    if (score >= 80 && suggestions.length === 0) {
      suggestions.push('Your processing speed and incidental learning are both strong. To keep building on these skills, seek out novel experiences that require quick adaptation \u2014 learning a new instrument, navigating unfamiliar places without GPS, or picking up a new card game.');
    }

    return suggestions.slice(0, 3);
  }

  /**
   * Generate final takeaway.
   */
  function generateTakeaway(score) {
    if (score >= 75) {
      return 'Your decoding ability is strong \u2014 fast processing, solid accuracy, and your brain is quietly learning patterns in the background. These are the skills that let you adapt to new situations, pick up routines, and keep pace in a fast-moving world.';
    }
    if (score >= 50) {
      return 'You showed solid decoding ability with room to grow. The good news is that processing speed and working memory are both responsive to practice \u2014 and the incidental learning measured in Round 3 can be strengthened with intentional strategies.';
    }
    return 'Remember that this is a snapshot of performance on one task, not a measure of intelligence or overall cognitive health. Many factors \u2014 alertness, screen familiarity, comfort with abstract symbols \u2014 influence the result. The skills this test measures improve with practice.';
  }

  /**
   * Build full results object.
   */
  function generateResults(rounds) {
    var score = finalScore(rounds);
    var style = classifyStyle(rounds);
    var summary = generateSummary(rounds, score);
    var analogy = generateAnalogy(score);
    var interpretation = generateInterpretation(rounds);
    var highlights = roundHighlights(rounds);
    var suggestions = generateSuggestions(rounds, score);
    var takeaway = generateTakeaway(score);

    return {
      score: score,
      style: style,
      summary: summary,
      analogy: analogy,
      interpretation: interpretation,
      highlights: highlights,
      suggestions: suggestions,
      takeaway: takeaway,
      rounds: rounds,
      roundLabels: ROUND_LABELS
    };
  }

  return {
    roundScore: roundScore,
    finalScore: finalScore,
    generateResults: generateResults
  };
})();
