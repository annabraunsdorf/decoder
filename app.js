/**
 * Decoder — main application state machine, round logic, and event handling.
 */

(function () {
  'use strict';

  // --- Screen flow ---
  var SCREENS = [
    'title', 'measures', 'processingSpeed', 'workingMemory', 'howItWorks',
    'practice', 'practiceComplete',
    'round1', 'roundComplete', 'interstitial2',
    'round2', 'roundComplete2', 'interstitial3',
    'round3', 'roundComplete3', 'results'
  ];

  // --- Round config ---
  var ROUND_CONFIG = {
    practice: { pairCount: 4, trialCount: 4, maxTime: null, keyHidden: false },
    round1:   { pairCount: 6, trialCount: 30, maxTime: 35, keyHidden: false },
    round2:   { pairCount: 9, trialCount: 40, maxTime: 50, keyHidden: false },
    round3:   { pairCount: 9, trialCount: 30, maxTime: 50, keyHidden: true }
  };

  // --- Session state ---
  var currentScreen = 'title';
  var mapping = null;        // digit→symbol mapping (generated once per session)
  var roundData = [];        // collected per-round results
  var activeRound = null;    // current round state

  // --- DOM helpers ---
  function $(id) { return document.getElementById(id); }
  function getScreen(name) { return document.getElementById('screen-' + name); }

  // --- Screen transitions ---
  function showScreen(name) {
    var prev = getScreen(currentScreen);
    var next = getScreen(name);
    if (prev) prev.classList.add('hidden');
    if (next) next.classList.remove('hidden');
    currentScreen = name;
  }

  // Custom flow — we can't use a simple goNext because of roundComplete screens
  var screenIndex = 0;

  function goNext() {
    screenIndex++;
    if (screenIndex < SCREENS.length) {
      var nextName = SCREENS[screenIndex];

      // roundComplete screens are transient (1.5s pause)
      if (nextName === 'roundComplete' || nextName === 'roundComplete2' || nextName === 'roundComplete3') {
        showScreen('roundComplete');
        setTimeout(function () {
          goNext();
        }, 1500);
        return;
      }

      showScreen(nextName);

      // Auto-init rounds
      if (nextName === 'practice') initRound('practice');
      else if (nextName === 'round1') initRound('round1');
      else if (nextName === 'round2') initRound('round2');
      else if (nextName === 'round3') initRound('round3');
    }
  }

  // --- Session initialization ---
  function initSession() {
    mapping = Symbols.generateMapping();
    roundData = [];
  }

  // --- Key rendering ---
  function renderKey(containerId, pairCount) {
    var container = $(containerId);
    if (!container) return;
    container.innerHTML = '';
    for (var d = 1; d <= pairCount; d++) {
      var pair = document.createElement('div');
      pair.className = 'key-pair';
      pair.innerHTML =
        '<span class="key-digit">' + d + '</span>' +
        '<span class="key-symbol">' + Symbols.renderSymbol(mapping[d - 1], 20) + '</span>';
      container.appendChild(pair);
    }
  }

  // --- Button rendering ---
  function renderButtons(containerId, pairCount) {
    var container = $(containerId);
    if (!container) return;

    // Clone container to remove any stale event listeners
    var newContainer = container.cloneNode(false);
    container.parentNode.replaceChild(newContainer, container);

    // Build the button set directly from the mapping for this pair count
    // This guarantees every digit 1..pairCount has its symbol as a button
    var symbolSet = [];
    for (var d = 0; d < pairCount; d++) {
      symbolSet.push(mapping[d]);
    }
    // Shuffle the symbol set for button order
    for (var i = symbolSet.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var temp = symbolSet[i];
      symbolSet[i] = symbolSet[j];
      symbolSet[j] = temp;
    }

    for (var k = 0; k < symbolSet.length; k++) {
      var btn = document.createElement('button');
      btn.className = 'symbol-btn';
      btn.innerHTML = Symbols.renderSymbol(symbolSet[k], 28);
      btn.dataset.symbolIndex = String(symbolSet[k]);
      newContainer.appendChild(btn);
    }

    // Single delegated handler
    newContainer.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      var target = e.target.closest('.symbol-btn');
      if (!target) return;
      var symbolIdx = parseInt(target.dataset.symbolIndex, 10);
      handleSymbolTap(symbolIdx, target);
    });
  }

  // --- Digit display ---
  function showDigit(containerId, digit) {
    var container = $(containerId);
    if (!container) return;
    container.innerHTML = '<span class="current-digit">' + digit + '</span>';
  }

  // --- Progress bar ---
  function updateProgress(containerId, current, total) {
    var container = $(containerId);
    if (!container) return;
    var pct = Math.min(100, (current / total) * 100);
    container.innerHTML =
      '<div class="progress-bar"><div class="progress-fill" style="width:' + pct + '%"></div></div>';
  }

  // --- Round initialization ---
  function initRound(roundKey) {
    var config = ROUND_CONFIG[roundKey];

    // Generate digit sequence
    var sequence = Symbols.generateDigitSequence(config.trialCount, config.pairCount);

    activeRound = {
      roundKey: roundKey,
      config: config,
      sequence: sequence,
      currentTrial: 0,
      startTime: null,
      trialStartTime: null,
      errors: 0,
      correctFirstTap: 0,
      totalResponseTime: 0,
      timerRAF: null,
      timerInterval: null,
      peekCount: 0,
      peekFreeItems: 0,
      peekActiveForTrial: false,
      peekLog: [],
      trialLog: [],
      finished: false
    };

    // Render key
    if (!config.keyHidden) {
      renderKey(roundKey + '-key', config.pairCount);
    } else {
      // Round 3: show peek button, setup revealed key
      var hiddenContainer = $(roundKey + '-key');
      var revealedContainer = $(roundKey + '-key-revealed');
      if (hiddenContainer) hiddenContainer.style.display = 'flex';
      if (revealedContainer) {
        revealedContainer.style.display = 'none';
        renderKey(roundKey + '-key-revealed', config.pairCount);
      }
    }

    // Render buttons
    renderButtons(roundKey + '-buttons', config.pairCount);

    // Show first digit
    showDigit(roundKey + '-digit', sequence[0]);
    activeRound.startTime = performance.now();
    activeRound.trialStartTime = performance.now();

    // Progress bar
    if ($(roundKey + '-progress')) {
      updateProgress(roundKey + '-progress', 0, config.trialCount);
    }

    // Timer
    if (config.maxTime) {
      startCountdownTimer(roundKey);
    }
  }

  // --- Timer ---
  function startCountdownTimer(roundKey) {
    var timerEl = $('timer-' + roundKey);
    var maxTime = activeRound.config.maxTime;

    function update() {
      if (!activeRound || activeRound.roundKey !== roundKey || activeRound.finished) return;
      var elapsed = (performance.now() - activeRound.startTime) / 1000;
      var remaining = Math.max(0, maxTime - elapsed);
      if (timerEl) timerEl.textContent = Math.ceil(remaining) + 's';

      if (remaining <= 0) {
        finishRound();
        return;
      }
      activeRound.timerRAF = requestAnimationFrame(update);
    }
    activeRound.timerRAF = requestAnimationFrame(update);
  }

  // --- Symbol tap handling ---
  function handleSymbolTap(symbolIndex, btnEl) {
    if (!activeRound || activeRound.finished) return;

    var currentDigit = activeRound.sequence[activeRound.currentTrial];
    var correctSymbol = mapping[currentDigit - 1];
    var isCorrect = (symbolIndex === correctSymbol);

    if (isCorrect) {
      // Log trial
      var responseTime = performance.now() - activeRound.trialStartTime;
      var tapCount = (activeRound._currentTrialTaps || 0) + 1;
      var firstTapCorrect = tapCount === 1;

      if (firstTapCorrect) activeRound.correctFirstTap++;
      if (!activeRound.peekActiveForTrial && activeRound.config.keyHidden) {
        activeRound.peekFreeItems++;
      }

      activeRound.totalResponseTime += responseTime;
      activeRound.trialLog.push({
        trial: activeRound.currentTrial,
        digit: currentDigit,
        correctSymbol: correctSymbol,
        firstTap: symbolIndex,
        firstTapCorrect: firstTapCorrect,
        tapsUntilCorrect: tapCount,
        responseTime: responseTime,
        peekActive: activeRound.peekActiveForTrial
      });

      // Green flash
      btnEl.classList.add('correct-flash');
      setTimeout(function () {
        btnEl.classList.remove('correct-flash');
      }, 150);

      // Advance
      activeRound.currentTrial++;
      activeRound._currentTrialTaps = 0;
      activeRound.peekActiveForTrial = false;

      if (activeRound.currentTrial >= activeRound.sequence.length) {
        finishRound();
      } else {
        // Show next digit
        var nextDigit = activeRound.sequence[activeRound.currentTrial];
        showDigit(activeRound.roundKey + '-digit', nextDigit);
        activeRound.trialStartTime = performance.now();

        // Update progress
        if ($(activeRound.roundKey + '-progress')) {
          updateProgress(activeRound.roundKey + '-progress', activeRound.currentTrial, activeRound.config.trialCount);
        }
      }
    } else {
      // Wrong tap
      activeRound.errors++;
      activeRound._currentTrialTaps = (activeRound._currentTrialTaps || 0) + 1;

      btnEl.classList.add('error-flash');
      setTimeout(function () {
        btnEl.classList.remove('error-flash');
      }, 200);
    }
  }

  // --- Peek mechanic (Round 3) ---
  function handlePeek() {
    if (!activeRound || activeRound.finished || !activeRound.config.keyHidden) return;

    var roundKey = activeRound.roundKey;
    var hiddenContainer = $(roundKey + '-key');
    var revealedContainer = $(roundKey + '-key-revealed');

    activeRound.peekCount++;
    activeRound.peekActiveForTrial = true;
    activeRound.peekLog.push({
      timestamp: performance.now() - activeRound.startTime,
      digit: activeRound.sequence[activeRound.currentTrial]
    });

    // Show key
    if (hiddenContainer) hiddenContainer.style.display = 'none';
    if (revealedContainer) revealedContainer.style.display = 'flex';

    // Auto-hide after 2 seconds
    setTimeout(function () {
      if (hiddenContainer) hiddenContainer.style.display = 'flex';
      if (revealedContainer) revealedContainer.style.display = 'none';
    }, 2000);
  }

  // --- Finish round ---
  function finishRound() {
    if (!activeRound || activeRound.finished) return;
    activeRound.finished = true;

    if (activeRound.timerRAF) cancelAnimationFrame(activeRound.timerRAF);

    var elapsed = (performance.now() - activeRound.startTime) / 1000;
    var roundKey = activeRound.roundKey;
    var isPractice = roundKey === 'practice';

    if (!isPractice) {
      roundData.push({
        itemsCompleted: activeRound.currentTrial,
        totalTime: elapsed,
        correctFirstTap: activeRound.correctFirstTap,
        errors: activeRound.errors,
        avgResponseTime: activeRound.currentTrial > 0 ? activeRound.totalResponseTime / activeRound.currentTrial : 0,
        peekCount: activeRound.peekCount,
        peekFreeItems: activeRound.peekFreeItems,
        earlyPeeks: countEarlyPeeks(activeRound),
        trialLog: activeRound.trialLog,
        peekLog: activeRound.peekLog
      });
    }

    activeRound = null;

    setTimeout(function () {
      if (isPractice) {
        showScreen('practiceComplete');
        // Manually set screenIndex to practiceComplete
        screenIndex = SCREENS.indexOf('practiceComplete');
      } else {
        goNext(); // goes to roundComplete, then auto-advances
      }
    }, 300);
  }

  function countEarlyPeeks(round) {
    var count = 0;
    for (var i = 0; i < round.peekLog.length; i++) {
      if (round.peekLog[i].digit <= 5) count++; // first ~5 items
    }
    return count;
  }

  // --- Results ---
  function showResults() {
    var results = Scoring.generateResults(roundData);
    renderResults(results);
    showScreen('results');
    screenIndex = SCREENS.indexOf('results');
  }

  function renderResults(r) {
    var container = $('results-container');
    var html = '';

    // 1. Score ring
    html += renderScoreRing(r.score);

    // 2. Summary
    html += '<div class="results-section">';
    html += '<div class="results-card"><p class="results-text">' + r.summary + '</p></div>';
    html += '</div>';

    // 3. Everyday analogy
    html += '<div class="results-section">';
    html += '<div class="results-section-title">In everyday terms</div>';
    html += '<div class="results-card"><p class="results-text-secondary">' + r.analogy + '</p></div>';
    html += '</div>';

    // 4. Disclaimer
    html += '<div class="disclaimer-card">';
    html += '<p class="disclaimer-text">This is one task, not a diagnosis, and not a measure of intelligence. Performance is influenced by many factors including alertness, screen familiarity, and comfort with abstract symbols. This task draws on processing speed, working memory, visual scanning, and incidental learning together.</p>';
    html += '</div>';

    // 5. Style classification
    html += '<div class="results-section">';
    html += '<div class="results-section-title">Your decoding style</div>';
    html += '<div class="results-card">';
    html += '<div class="style-label">' + r.style.label + '</div>';
    html += '<p class="results-text-secondary">' + r.style.description + '</p>';
    html += '</div></div>';

    // 6. Round breakdown
    html += '<div class="results-section">';
    html += '<div class="results-section-title">Round by round</div>';
    html += '<div class="results-card"><div class="round-breakdown">';
    var maxItems = [30, 40, 30];
    for (var i = 0; i < r.rounds.length; i++) {
      var rd = r.rounds[i];
      var avgSpeed = rd.itemsCompleted > 0 ? (rd.totalTime / rd.itemsCompleted).toFixed(1) : '-';
      html += '<div class="round-row">';
      html += '<div>';
      html += '<span class="round-row-label">Round ' + (i + 1) + '</span>';
      html += '<span class="round-row-rule">' + r.roundLabels[i].short + '</span>';
      html += '<span class="round-row-rule-detail">' + r.roundLabels[i].rule + '</span>';
      if (r.highlights[i]) {
        html += '<span class="round-row-note">' + r.highlights[i] + '</span>';
      }
      html += '</div>';
      html += '<div class="round-row-stats">';
      html += rd.itemsCompleted + '/' + maxItems[i] + ' items<br>';
      html += avgSpeed + 's avg<br>';
      html += rd.errors + ' error' + (rd.errors !== 1 ? 's' : '');
      if (i === 2) {
        html += '<br>' + (rd.peekCount || 0) + ' peek' + ((rd.peekCount || 0) !== 1 ? 's' : '');
      }
      html += '</div></div>';
      html += '<div class="round-detail-text">' + r.roundLabels[i].detail + '</div>';
    }
    html += '</div>';
    html += '<div class="interpretation-note">' + r.interpretation + '</div>';
    html += '</div></div>';

    // 7. Suggestions
    if (r.suggestions.length > 0) {
      html += '<div class="results-section">';
      html += '<div class="results-section-title">Tips for improvement</div>';
      html += '<div class="results-card">';
      for (var s = 0; s < r.suggestions.length; s++) {
        html += '<div class="suggestion-item">' + r.suggestions[s] + '</div>';
      }
      html += '</div></div>';
    }

    // 8. Final takeaway
    html += '<div class="final-takeaway">';
    html += '<p class="final-takeaway-text">' + r.takeaway + '</p>';
    html += '</div>';

    container.innerHTML = html;
  }

  function renderScoreRing(score) {
    var radius = 62;
    var circumference = 2 * Math.PI * radius;
    var progress = (score / 100) * circumference;
    var offset = circumference - progress;

    var color = '#4ADE80';
    if (score < 40) color = '#EF4444';
    else if (score < 65) color = '#FBBF24';

    return '<div class="score-ring">' +
      '<svg width="160" height="160" viewBox="0 0 160 160">' +
      '<circle cx="80" cy="80" r="' + radius + '" stroke="#2A2A2E" stroke-width="8" fill="none"/>' +
      '<circle cx="80" cy="80" r="' + radius + '" stroke="' + color + '" stroke-width="8" fill="none" ' +
      'stroke-dasharray="' + circumference + '" stroke-dashoffset="' + offset + '" stroke-linecap="round"/>' +
      '</svg>' +
      '<div class="score-value">' +
      '<span class="score-number" style="color:' + color + '">' + score + '</span>' +
      '<span class="score-label">out of 100</span>' +
      '</div></div>';
  }

  // --- Reset ---
  function reset() {
    roundData = [];
    activeRound = null;
    mapping = null;
    screenIndex = 0;
    $('results-container').innerHTML = '';
    showScreen('title');
  }

  // --- Event delegation ---
  document.addEventListener('pointerdown', function (e) {
    var btn = e.target.closest('[data-action]');
    if (!btn) return;
    e.preventDefault();
    var action = btn.dataset.action;
    if (action === 'next') {
      // Init session on first next from title
      if (currentScreen === 'title') initSession();
      goNext();
    } else if (action === 'reset') {
      reset();
    }
  });

  // Peek button
  document.addEventListener('pointerdown', function (e) {
    var peekBtn = e.target.closest('.peek-btn');
    if (peekBtn) {
      e.preventDefault();
      handlePeek();
    }
  });

  // Prevent context menu
  document.addEventListener('contextmenu', function (e) {
    e.preventDefault();
  });

  // Handle the roundComplete → results transition for round 3
  // Override goNext for results screen
  var originalGoNext = goNext;

  // Patch: after round3's roundComplete, show results
  // The SCREENS array handles this via 'roundComplete3' → 'results'
  // but we need to detect when we reach 'results' to call showResults()
  var _origShowScreen = showScreen;
  showScreen = function (name) {
    _origShowScreen(name);
    if (name === 'results') {
      showResults();
    }
  };

  // --- Init ---
  showScreen('title');
})();
