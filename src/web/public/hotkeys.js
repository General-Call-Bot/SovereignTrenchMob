/**
 * Elite Trading Hotkeys - Fast keyboard control for pro traders
 * Phase 3: Elite UX Features
 */

// Hotkey configuration
const HOTKEYS = {
  // Position Management
  'e': { action: 'enterTopPosition', desc: 'Enter top-scoring alert' },
  'x': { action: 'exitSelectedPosition', desc: 'Exit selected position' },
  'Escape': { action: 'closeModals', desc: 'Close all modals' },

  // Navigation
  'j': { action: 'selectNext', desc: 'Select next alert' },
  'k': { action: 'selectPrev', desc: 'Select previous alert' },
  'ArrowDown': { action: 'selectNext', desc: 'Select next alert' },
  'ArrowUp': { action: 'selectPrev', desc: 'Select previous alert' },

  // Sorting
  '1': { action: 'sortByScore', desc: 'Sort by score' },
  '2': { action: 'sortByRecent', desc: 'Sort by recent' },
  '3': { action: 'sortBySignals', desc: 'Sort by signals' },

  // Quick Trading Actions (new)
  'b': { action: 'quickBuy', desc: 'Quick buy selected (0.1 SOL)' },
  't': { action: 'toggleTrack', desc: 'Track/untrack selected alert' },
  'm': { action: 'toggleSound', desc: 'Toggle sound (m for mute)' },

  // Quick Actions
  's': { action: 'quickSell', desc: 'Quick sell 50% of selected position' },
  'c': { action: 'focusChat', desc: 'Focus chat input' },
  '/': { action: 'focusFilter', desc: 'Focus score filter' },
  '?': { action: 'showHelp', desc: 'Show hotkey help' },

  // Position Actions (when position is selected)
  'Shift+1': { action: 'sell25', desc: 'Sell 25%' },
  'Shift+2': { action: 'sell50', desc: 'Sell 50%' },
  'Shift+3': { action: 'sellAll', desc: 'Sell 100%' },
  'Shift+x': { action: 'exitAll', desc: 'Exit all positions' },

  // Alert Actions
  'Enter': { action: 'enterSelectedAlert', desc: 'Enter selected alert' },
  'd': { action: 'dismissSelectedAlert', desc: 'Dismiss selected alert' },
  'a': { action: 'openAxiom', desc: 'Open Axiom for selected' },
  'p': { action: 'openPump', desc: 'Open PumpFun for selected' },
  'g': { action: 'openDexScreener', desc: 'Open DexScreener for selected' }
};

// State
let selectedAlertIndex = -1;
let selectedPositionIndex = -1;
let helpModalVisible = false;

/**
 * Check if user is typing in an input field
 */
function isInputActive() {
  const activeEl = document.activeElement;
  return activeEl && (
    activeEl.tagName === 'INPUT' ||
    activeEl.tagName === 'TEXTAREA' ||
    activeEl.isContentEditable
  );
}

/**
 * Get the key combination string from a keyboard event
 */
function getKeyCombo(e) {
  let combo = '';
  if (e.shiftKey) combo += 'Shift+';
  if (e.ctrlKey) combo += 'Ctrl+';
  if (e.altKey) combo += 'Alt+';
  combo += e.key;
  return combo;
}

/**
 * Initialize the hotkey system
 */
function initHotkeys() {
  document.addEventListener('keydown', handleKeyDown);
  createHelpModal();
  console.log('Hotkeys initialized. Press ? for help.');
}

/**
 * Main keydown handler
 */
function handleKeyDown(e) {
  // Allow typing in inputs (except Escape)
  if (isInputActive() && e.key !== 'Escape') {
    return;
  }

  const keyCombo = getKeyCombo(e);
  const hotkey = HOTKEYS[keyCombo] || HOTKEYS[e.key];

  if (hotkey) {
    e.preventDefault();
    executeAction(hotkey.action);
  }
}

/**
 * Execute a hotkey action
 */
function executeAction(action) {
  switch (action) {
    // Position Management
    case 'enterTopPosition':
      enterTopScoringAlert();
      break;
    case 'exitSelectedPosition':
      exitSelectedPosition();
      break;
    case 'closeModals':
      closeAllModals();
      break;

    // Navigation
    case 'selectNext':
      selectNextAlert();
      break;
    case 'selectPrev':
      selectPrevAlert();
      break;

    // Sorting
    case 'sortByScore':
      setSortOption('score');
      break;
    case 'sortByRecent':
      setSortOption('recent');
      break;
    case 'sortBySignals':
      setSortOption('signals');
      break;

    // Quick Actions
    case 'toggleSound':
      toggleSoundSetting();
      break;
    case 'focusChat':
      focusChatInput();
      break;
    case 'focusFilter':
      focusScoreFilter();
      break;
    case 'showHelp':
      toggleHelpModal();
      break;

    // Quick Trading Actions
    case 'quickBuy':
      quickBuySelected();
      break;
    case 'toggleTrack':
      toggleTrackSelected();
      break;
    case 'quickSell':
      quickSellSelected();
      break;

    // Position Actions
    case 'sell25':
      sellSelectedPercent(25);
      break;
    case 'sell50':
      sellSelectedPercent(50);
      break;
    case 'sellAll':
      sellSelectedPercent(100);
      break;
    case 'exitAll':
      exitAllPositions();
      break;

    // Alert Actions
    case 'enterSelectedAlert':
      enterSelectedAlert();
      break;
    case 'dismissSelectedAlert':
      dismissSelectedAlert();
      break;
    case 'openAxiom':
      openSelectedAxiom();
      break;
    case 'openPump':
      openSelectedPump();
      break;
    case 'openDexScreener':
      openSelectedDexScreener();
      break;
  }
}

// ===========================================
// NAVIGATION ACTIONS
// ===========================================

function selectNextAlert() {
  const cards = document.querySelectorAll('.token-card');
  if (cards.length === 0) return;

  // Clear previous selection
  cards.forEach(c => c.classList.remove('hotkey-selected'));

  selectedAlertIndex++;
  if (selectedAlertIndex >= cards.length) {
    selectedAlertIndex = 0;
  }

  const card = cards[selectedAlertIndex];
  card.classList.add('hotkey-selected');
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  showSelectionToast(card.querySelector('.token-name')?.textContent || 'Alert');
}

function selectPrevAlert() {
  const cards = document.querySelectorAll('.token-card');
  if (cards.length === 0) return;

  // Clear previous selection
  cards.forEach(c => c.classList.remove('hotkey-selected'));

  selectedAlertIndex--;
  if (selectedAlertIndex < 0) {
    selectedAlertIndex = cards.length - 1;
  }

  const card = cards[selectedAlertIndex];
  card.classList.add('hotkey-selected');
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  showSelectionToast(card.querySelector('.token-name')?.textContent || 'Alert');
}

function getSelectedAlert() {
  const cards = document.querySelectorAll('.token-card');
  if (selectedAlertIndex >= 0 && selectedAlertIndex < cards.length) {
    return cards[selectedAlertIndex];
  }
  return null;
}

// ===========================================
// POSITION MANAGEMENT ACTIONS
// ===========================================

function enterTopScoringAlert() {
  // Get the first (top-scoring) alert card
  const topCard = document.querySelector('.token-card');
  if (!topCard) {
    showToast('No alerts available', 'warning');
    return;
  }

  const mintAddress = topCard.dataset.mint;
  if (!mintAddress) return;

  // Get the card data from the global alerts Map
  const cardData = window.alerts?.get(mintAddress);
  if (cardData && typeof openEntryModal === 'function') {
    openEntryModal(cardData);
    showToast('Opening entry modal for top alert', 'info');
  } else {
    // Fallback: click the button
    const enterBtn = topCard.querySelector('.btn-enter-position');
    if (enterBtn && !enterBtn.disabled) {
      enterBtn.click();
    }
  }
}

function enterSelectedAlert() {
  const card = getSelectedAlert();
  if (!card) {
    showToast('No alert selected. Use j/k to navigate.', 'warning');
    return;
  }

  const mintAddress = card.dataset.mint;
  const cardData = window.alerts?.get(mintAddress);

  if (cardData && typeof openEntryModal === 'function') {
    openEntryModal(cardData);
  } else {
    const enterBtn = card.querySelector('.btn-enter-position');
    if (enterBtn && !enterBtn.disabled) {
      enterBtn.click();
    }
  }
}

function exitSelectedPosition() {
  const positionCards = document.querySelectorAll('.position-card');
  if (positionCards.length === 0) {
    showToast('No positions to exit', 'warning');
    return;
  }

  // If there's only one, exit it
  if (positionCards.length === 1) {
    const exitBtn = positionCards[0].querySelector('.btn-exit-position');
    if (exitBtn) exitBtn.click();
    return;
  }

  // Otherwise, use the selected position or first one
  const selectedPos = document.querySelector('.position-card.hotkey-selected') || positionCards[0];
  const exitBtn = selectedPos.querySelector('.btn-exit-position');
  if (exitBtn) exitBtn.click();
}

function exitAllPositions() {
  const positionCards = document.querySelectorAll('.position-card');
  if (positionCards.length === 0) {
    showToast('No positions to exit', 'warning');
    return;
  }

  if (confirm(`Exit all ${positionCards.length} positions?`)) {
    positionCards.forEach(card => {
      const exitBtn = card.querySelector('.btn-exit-position');
      if (exitBtn) exitBtn.click();
    });
  }
}

function sellSelectedPercent(percent) {
  const selectedPos = document.querySelector('.position-card.hotkey-selected');
  const positionCards = document.querySelectorAll('.position-card');

  let targetCard = selectedPos || positionCards[0];
  if (!targetCard) {
    showToast('No position to sell', 'warning');
    return;
  }

  const sellBtn = targetCard.querySelector(`.btn-partial-sell[data-percent="${percent}"]`);
  if (sellBtn) {
    sellBtn.click();
  }
}

// ===========================================
// SORTING ACTIONS
// ===========================================

function setSortOption(value) {
  const sortSelect = document.getElementById('sort-select');
  if (sortSelect) {
    sortSelect.value = value;
    sortSelect.dispatchEvent(new Event('change'));
    showToast(`Sorted by ${value}`, 'info');
  }
}

// ===========================================
// QUICK TRADING ACTIONS
// ===========================================

/**
 * Quick buy with preset amount (0.1 SOL)
 */
function quickBuySelected() {
  const card = getSelectedAlert();
  if (!card) {
    showToast('No alert selected. Use j/k to navigate.', 'warning');
    return;
  }

  const mintAddress = card.dataset.mint;
  const cardData = window.alerts?.get(mintAddress);

  if (!cardData) {
    showToast('Could not find alert data', 'warning');
    return;
  }

  // Open buy modal with preset amount
  if (typeof openBuyModal === 'function') {
    openBuyModal(cardData);
    // Pre-fill with 0.1 SOL after a short delay
    setTimeout(() => {
      const amountInput = document.getElementById('buy-amount');
      if (amountInput) {
        amountInput.value = '0.1';
        amountInput.dispatchEvent(new Event('input'));
      }
    }, 100);
    showToast('Quick buy: 0.1 SOL preset', 'info');
  } else {
    // Fallback to click
    const buyBtn = card.querySelector('.btn-buy');
    if (buyBtn) buyBtn.click();
  }
}

/**
 * Toggle tracking for selected alert
 */
function toggleTrackSelected() {
  const card = getSelectedAlert();
  if (!card) {
    showToast('No alert selected. Use j/k to navigate.', 'warning');
    return;
  }

  const trackBtn = card.querySelector('.btn-enter-position');
  if (trackBtn && !trackBtn.disabled) {
    trackBtn.click();
    showToast('Tracking position', 'info');
  } else if (trackBtn && trackBtn.disabled) {
    showToast('Already tracking this position', 'info');
  }
}

/**
 * Quick sell 50% of first position (or selected)
 */
function quickSellSelected() {
  const selectedPos = document.querySelector('.position-card.hotkey-selected');
  const positionCards = document.querySelectorAll('.position-card');

  let targetCard = selectedPos || positionCards[0];
  if (!targetCard) {
    showToast('No position to sell', 'warning');
    return;
  }

  // Try real sell first, then tracked sell
  let sellBtn = targetCard.querySelector('.btn-real-sell[data-percent="50"]');
  if (!sellBtn) {
    sellBtn = targetCard.querySelector('.btn-partial-sell[data-percent="50"]');
  }

  if (sellBtn) {
    sellBtn.click();
    showToast('Selling 50%', 'info');
  } else {
    showToast('Could not find sell button', 'warning');
  }
}

// ===========================================
// QUICK ACTIONS
// ===========================================

function toggleSoundSetting() {
  const soundToggle = document.getElementById('sound-toggle');
  if (soundToggle) {
    soundToggle.click();
  }
}

function focusChatInput() {
  const chatInput = document.getElementById('chat-input');
  if (chatInput) {
    chatInput.focus();
    showToast('Chat focused', 'info');
  }
}

function focusScoreFilter() {
  const scoreFilter = document.getElementById('score-filter');
  if (scoreFilter) {
    scoreFilter.focus();
    showToast('Filter focused. Use arrow keys to adjust.', 'info');
  }
}

function closeAllModals() {
  // Close entry modal
  const entryModal = document.getElementById('entry-modal');
  if (entryModal && entryModal.style.display !== 'none') {
    entryModal.style.display = 'none';
  }

  // Close help modal
  const helpModal = document.getElementById('hotkey-help-modal');
  if (helpModal && helpModal.style.display !== 'none') {
    helpModal.style.display = 'none';
    helpModalVisible = false;
  }

  // Clear any selections
  document.querySelectorAll('.hotkey-selected').forEach(el => {
    el.classList.remove('hotkey-selected');
  });
  selectedAlertIndex = -1;
}

// ===========================================
// ALERT ACTIONS
// ===========================================

function dismissSelectedAlert() {
  const card = getSelectedAlert();
  if (!card) {
    showToast('No alert selected', 'warning');
    return;
  }

  const dismissBtn = card.querySelector('.btn-dismiss');
  if (dismissBtn) {
    dismissBtn.click();
    // Move selection to next card
    selectNextAlert();
  }
}

function openSelectedAxiom() {
  const card = getSelectedAlert();
  if (!card) {
    showToast('No alert selected', 'warning');
    return;
  }

  const axiomLink = card.querySelector('.btn-primary');
  if (axiomLink && axiomLink.href) {
    window.open(axiomLink.href, '_blank');
  }
}

function openSelectedPump() {
  const card = getSelectedAlert();
  if (!card) {
    showToast('No alert selected', 'warning');
    return;
  }

  const pumpLink = card.querySelector('.btn-pump');
  if (pumpLink && pumpLink.href) {
    window.open(pumpLink.href, '_blank');
  }
}

function openSelectedDexScreener() {
  const card = getSelectedAlert();
  if (!card) {
    showToast('No alert selected', 'warning');
    return;
  }

  const dexLink = card.querySelector('.btn-dexscreener');
  if (dexLink && dexLink.href) {
    window.open(dexLink.href, '_blank');
    showToast('Opened DexScreener', 'info');
  } else {
    // Fallback: construct URL manually
    const mint = card.dataset.mint;
    if (mint) {
      window.open(`https://dexscreener.com/solana/${mint}`, '_blank');
      showToast('Opened DexScreener', 'info');
    }
  }
}

// ===========================================
// HELP MODAL
// ===========================================

function createHelpModal() {
  const modal = document.createElement('div');
  modal.id = 'hotkey-help-modal';
  modal.className = 'hotkey-modal';
  modal.style.display = 'none';

  const categories = {
    'Navigation': ['j', 'k', 'ArrowUp', 'ArrowDown'],
    'Quick Trading': ['b', 't', 's'],
    'Position Management': ['e', 'Enter', 'x', 'Escape'],
    'Partial Sells': ['Shift+1', 'Shift+2', 'Shift+3', 'Shift+x'],
    'Sorting': ['1', '2', '3'],
    'Quick Actions': ['m', 'c', '/', '?'],
    'Alert Actions': ['d', 'a', 'p', 'g']
  };

  let html = `
    <div class="hotkey-modal-content">
      <div class="hotkey-modal-header">
        <h3>Keyboard Shortcuts</h3>
        <button class="hotkey-modal-close" onclick="toggleHelpModal()">&times;</button>
      </div>
      <div class="hotkey-modal-body">
  `;

  for (const [category, keys] of Object.entries(categories)) {
    html += `<div class="hotkey-category"><h4>${category}</h4>`;
    for (const key of keys) {
      const hotkey = HOTKEYS[key];
      if (hotkey) {
        const displayKey = key.replace('Arrow', '').replace('Shift+', 'Shift + ');
        html += `
          <div class="hotkey-item">
            <kbd>${displayKey}</kbd>
            <span>${hotkey.desc}</span>
          </div>
        `;
      }
    }
    html += `</div>`;
  }

  html += `
      </div>
      <div class="hotkey-modal-footer">
        <span class="hotkey-hint">Press <kbd>?</kbd> or <kbd>Escape</kbd> to close</span>
      </div>
    </div>
  `;

  modal.innerHTML = html;
  document.body.appendChild(modal);

  // Close on backdrop click
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      toggleHelpModal();
    }
  });
}

function toggleHelpModal() {
  const modal = document.getElementById('hotkey-help-modal');
  if (!modal) return;

  helpModalVisible = !helpModalVisible;
  modal.style.display = helpModalVisible ? 'flex' : 'none';
}

// ===========================================
// TOAST NOTIFICATIONS
// ===========================================

function showToast(message, type = 'info') {
  // Remove existing toast
  const existingToast = document.querySelector('.hotkey-toast');
  if (existingToast) existingToast.remove();

  const toast = document.createElement('div');
  toast.className = `hotkey-toast hotkey-toast-${type}`;
  toast.textContent = message;
  document.body.appendChild(toast);

  // Animate in
  setTimeout(() => toast.classList.add('show'), 10);

  // Remove after 1.5 seconds
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 1500);
}

function showSelectionToast(name) {
  showToast(`Selected: ${name}`, 'info');
}

// ===========================================
// INITIALIZATION
// ===========================================

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initHotkeys);
} else {
  initHotkeys();
}

// Export for use in other scripts
window.hotkeys = {
  HOTKEYS,
  executeAction,
  toggleHelpModal,
  selectNextAlert,
  selectPrevAlert
};
