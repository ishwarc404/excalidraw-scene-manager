// Excalidraw Scene Manager - Content Script
// This script runs on excalidraw.com and handles localStorage interactions

// Keys that Excalidraw uses for storing data
const EXCALIDRAW_KEYS = ['excalidraw', 'excalidraw-state'];

// Listen for messages from popup or background script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message).then(sendResponse).catch(error => {
    console.error('Error handling message:', error);
    sendResponse({ success: false, error: error.message });
  });
  return true; // Keep the message channel open for async response
});

// Handle incoming messages
async function handleMessage(message) {
  switch (message.action) {
    case 'getExcalidrawData':
      return getExcalidrawData();

    case 'setExcalidrawData':
      return setExcalidrawData(message.data);

    case 'clearExcalidraw':
      return clearExcalidraw();

    case 'autoSave':
      return autoSave(message.sceneId);

    default:
      return { success: false, error: 'Unknown action' };
  }
}

// Get current Excalidraw data from localStorage
function getExcalidrawData() {
  try {
    const data = {};

    for (const key of EXCALIDRAW_KEYS) {
      const value = localStorage.getItem(key);
      if (value !== null) {
        data[key] = value;
      }
    }

    // Check if we actually got any Excalidraw data
    if (Object.keys(data).length === 0) {
      return {
        success: false,
        error: 'No Excalidraw data found. Try drawing something first.'
      };
    }

    return { success: true, data: data };
  } catch (error) {
    console.error('Error getting Excalidraw data:', error);
    return { success: false, error: error.message };
  }
}

// Set Excalidraw data to localStorage and reload the page
function setExcalidrawData(data) {
  try {
    if (!data || typeof data !== 'object') {
      return { success: false, error: 'Invalid data' };
    }

    // Set each key in localStorage
    for (const key of EXCALIDRAW_KEYS) {
      if (data[key] !== undefined) {
        localStorage.setItem(key, data[key]);
      }
    }

    // Reload the page to apply changes
    // Excalidraw reads from localStorage on page load
    window.location.reload();

    return { success: true };
  } catch (error) {
    console.error('Error setting Excalidraw data:', error);
    return { success: false, error: error.message };
  }
}

// Clear Excalidraw data (new scene)
function clearExcalidraw() {
  try {
    // Remove Excalidraw keys from localStorage
    for (const key of EXCALIDRAW_KEYS) {
      localStorage.removeItem(key);
    }

    // Reload the page to start fresh
    window.location.reload();

    return { success: true };
  } catch (error) {
    console.error('Error clearing Excalidraw:', error);
    return { success: false, error: error.message };
  }
}

// Auto-save the current scene
async function autoSave(sceneId) {
  try {
    const dataResult = getExcalidrawData();

    if (!dataResult.success) {
      return dataResult;
    }

    // Get existing scene from storage
    const storageData = await chrome.storage.local.get(['scenes']);
    const scenes = storageData.scenes || {};
    const scene = scenes[sceneId];

    if (!scene) {
      return { success: false, error: 'Scene not found' };
    }

    // Update scene data
    scene.data = dataResult.data;
    scene.updatedAt = Date.now();
    scenes[sceneId] = scene;

    // Save back to storage
    await chrome.storage.local.set({ scenes: scenes });

    console.log('Auto-saved scene:', scene.name);
    return { success: true };
  } catch (error) {
    console.error('Error auto-saving:', error);
    return { success: false, error: error.message };
  }
}

// Notify background script that content script is ready
chrome.runtime.sendMessage({ action: 'contentScriptReady' });

// ============================================
// Immediate Save on Change Detection
// ============================================

let lastSavedData = null;
let saveTimeout = null;
const SAVE_DEBOUNCE_MS = 1500; // Wait 1.5 seconds after last change

// Get current data hash for comparison
function getDataHash() {
  const data = localStorage.getItem('excalidraw');
  return data ? data.length + '_' + (data.slice(0, 100) + data.slice(-100)) : null;
}

// Check if data has changed and trigger save
async function checkAndSave() {
  const currentHash = getDataHash();

  if (currentHash && currentHash !== lastSavedData) {
    const storageData = await chrome.storage.local.get(['activeSceneId']);

    if (storageData.activeSceneId) {
      const result = await autoSave(storageData.activeSceneId);
      if (result.success) {
        lastSavedData = currentHash;
      }
    }
  }
}

// Debounced save trigger
function triggerDebouncedSave() {
  if (saveTimeout) {
    clearTimeout(saveTimeout);
  }
  saveTimeout = setTimeout(checkAndSave, SAVE_DEBOUNCE_MS);
}

// Watch for changes using multiple methods
function startChangeDetection() {
  // Initialize last saved data
  lastSavedData = getDataHash();

  // Method 1: Override localStorage.setItem to detect writes
  const originalSetItem = localStorage.setItem.bind(localStorage);
  localStorage.setItem = function(key, value) {
    originalSetItem(key, value);
    if (key === 'excalidraw') {
      triggerDebouncedSave();
    }
  };

  // Method 2: Periodic check as fallback (every 3 seconds)
  setInterval(() => {
    const currentHash = getDataHash();
    if (currentHash !== lastSavedData) {
      triggerDebouncedSave();
    }
  }, 3000);

  console.log('Excalidraw Scene Manager: Change detection started');
}

// Start change detection when page is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startChangeDetection);
} else {
  startChangeDetection();
}

// ============================================
// Scene Selector in Excalidraw's Dropdown Menu
// ============================================

// Inject custom styles for our menu items
function injectMenuStyles() {
  if (document.getElementById('scene-manager-styles')) return;

  const style = document.createElement('style');
  style.id = 'scene-manager-styles';
  style.textContent = `
    .scene-manager-section-title {
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--color-gray-50);
      text-transform: uppercase;
      letter-spacing: 0.5px;
      padding: 0.5rem 1rem 0.25rem;
      margin-top: 0.25rem;
    }
    .scene-manager-item {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.5rem 1rem;
      cursor: pointer;
      transition: background 0.1s;
      color: var(--color-on-surface);
    }
    .scene-manager-item:hover {
      background: var(--color-surface-mid);
    }
    .scene-manager-item.active {
      background: var(--color-primary-light);
    }
    .scene-manager-item__icon {
      width: 1.25rem;
      height: 1.25rem;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .scene-manager-item__icon svg {
      width: 1.125rem;
      height: 1.125rem;
    }
    .scene-manager-item__text {
      flex: 1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-size: 0.875rem;
    }
    .scene-manager-item__badge {
      font-size: 0.625rem;
      background: var(--color-primary);
      color: white;
      padding: 0.125rem 0.375rem;
      border-radius: 0.25rem;
      text-transform: uppercase;
    }
    .scene-manager-empty {
      color: var(--color-gray-50);
      font-style: italic;
      padding: 0.5rem 1rem;
      font-size: 0.8125rem;
    }
  `;
  document.head.appendChild(style);
}

// SVG icon for scenes (document icon)
const sceneIcon = `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.25">
  <path d="M4.167 2.5h8.75L16.25 5.833v11.667a.833.833 0 0 1-.833.833H4.167a.833.833 0 0 1-.834-.833V3.333a.833.833 0 0 1 .834-.833Z"/>
  <path d="M12.5 2.5v4.167h4.167M6.667 10h6.666M6.667 13.333h6.666"/>
</svg>`;

// Create the scene selector section
async function createSceneSection() {
  const data = await chrome.storage.local.get(['scenes', 'activeSceneId']);
  const scenes = data.scenes || {};
  const activeSceneId = data.activeSceneId;
  const sceneArray = Object.values(scenes).sort((a, b) => b.updatedAt - a.updatedAt);

  const container = document.createElement('div');
  container.className = 'scene-manager-container';
  container.setAttribute('data-scene-manager', 'true');

  // Divider
  const divider = document.createElement('div');
  divider.style.cssText = 'height: 1px; background-color: var(--default-border-color); margin: 0.5rem 0; flex: 0 0 auto;';
  container.appendChild(divider);

  // Section title
  const title = document.createElement('div');
  title.className = 'scene-manager-section-title';
  title.textContent = 'Saved Scenes';
  container.appendChild(title);

  if (sceneArray.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'scene-manager-empty';
    empty.textContent = 'No saved scenes';
    container.appendChild(empty);
  } else {
    // Scene items (show up to 5)
    const displayScenes = sceneArray.slice(0, 5);
    for (const scene of displayScenes) {
      const item = document.createElement('div');
      item.className = 'scene-manager-item' + (scene.id === activeSceneId ? ' active' : '');
      item.setAttribute('data-scene-id', scene.id);

      const icon = document.createElement('div');
      icon.className = 'scene-manager-item__icon';
      icon.innerHTML = sceneIcon;

      const text = document.createElement('div');
      text.className = 'scene-manager-item__text';
      text.textContent = scene.name;

      item.appendChild(icon);
      item.appendChild(text);

      if (scene.id === activeSceneId) {
        const badge = document.createElement('span');
        badge.className = 'scene-manager-item__badge';
        badge.textContent = 'Active';
        item.appendChild(badge);
      }

      item.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        loadSceneFromMenu(scene.id);
      });

      container.appendChild(item);
    }

    // Show count if more scenes exist
    if (sceneArray.length > 5) {
      const more = document.createElement('div');
      more.className = 'scene-manager-empty';
      more.textContent = `+${sceneArray.length - 5} more in extension popup`;
      container.appendChild(more);
    }
  }

  return container;
}

// Load a scene when clicked from menu
async function loadSceneFromMenu(sceneId) {
  try {
    const data = await chrome.storage.local.get(['scenes']);
    const scenes = data.scenes || {};
    const scene = scenes[sceneId];

    if (!scene) {
      console.error('Scene not found:', sceneId);
      return;
    }

    // Set the scene data
    setExcalidrawData(scene.data);

    // Update active scene
    await chrome.storage.local.set({ activeSceneId: sceneId });

    // Notify background script
    chrome.runtime.sendMessage({ action: 'setActiveScene', sceneId: sceneId });
  } catch (error) {
    console.error('Error loading scene from menu:', error);
  }
}

// Inject scene selector into dropdown menu
async function injectSceneSelector(menu) {
  // Don't inject if already present
  if (menu.querySelector('[data-scene-manager]')) return;

  const menuContainer = menu.querySelector('.dropdown-menu-container');
  if (!menuContainer) return;

  const sceneSection = await createSceneSection();
  menuContainer.appendChild(sceneSection);
}

// Watch for dropdown menu to appear
function watchForDropdownMenu() {
  injectMenuStyles();

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          // Check if this is the dropdown menu or contains it
          const dropdown = node.matches?.('.dropdown-menu')
            ? node
            : node.querySelector?.('.dropdown-menu');

          if (dropdown && dropdown.closest('.dropdown-menu-container')) {
            injectSceneSelector(dropdown);
          }
        }
      }
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
}

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', watchForDropdownMenu);
} else {
  watchForDropdownMenu();
}

// ============================================
// Left Panel Buttons (New Scene & Export)
// ============================================

// Add styles for left panel buttons
function injectLeftPanelStyles() {
  if (document.getElementById('scene-manager-panel-styles')) return;

  const style = document.createElement('style');
  style.id = 'scene-manager-panel-styles';
  style.textContent = `
    .scene-manager-panel {
      position: fixed;
      top: 60px;
      left: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      z-index: 4;
    }
    .scene-manager-panel-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 36px;
      height: 36px;
      border: none;
      border-radius: 8px;
      background: var(--island-bg-color, #fff);
      box-shadow: 0 0 0 1px var(--default-border-color, #e0e0e0), 0 2px 4px rgba(0,0,0,0.05);
      cursor: pointer;
      transition: background 0.15s, box-shadow 0.15s;
      color: var(--color-on-surface, #1e1e1e);
    }
    .scene-manager-panel-btn:hover {
      background: var(--color-surface-high, #f5f5f5);
      box-shadow: 0 0 0 1px var(--color-primary, #6965db), 0 2px 8px rgba(0,0,0,0.1);
    }
    .scene-manager-panel-btn:active {
      transform: scale(0.95);
    }
    .scene-manager-panel-btn svg {
      width: 18px;
      height: 18px;
    }
    .scene-manager-panel-btn[data-tooltip]:hover::after {
      content: attr(data-tooltip);
      position: absolute;
      left: 44px;
      top: 50%;
      transform: translateY(-50%);
      background: var(--island-bg-color, #fff);
      color: var(--color-on-surface, #1e1e1e);
      padding: 6px 10px;
      border-radius: 6px;
      font-size: 12px;
      white-space: nowrap;
      box-shadow: 0 2px 8px rgba(0,0,0,0.15);
      z-index: 10;
    }
  `;
  document.head.appendChild(style);
}

// Icons for panel buttons
const newSceneIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
  <polyline points="14 2 14 8 20 8"/>
  <line x1="12" y1="18" x2="12" y2="12"/>
  <line x1="9" y1="15" x2="15" y2="15"/>
</svg>`;

const exportIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
  <polyline points="7 10 12 15 17 10"/>
  <line x1="12" y1="15" x2="12" y2="3"/>
</svg>`;

// Create left panel with buttons
function createLeftPanel() {
  if (document.getElementById('scene-manager-panel')) return;

  injectLeftPanelStyles();

  const panel = document.createElement('div');
  panel.id = 'scene-manager-panel';
  panel.className = 'scene-manager-panel';

  // New Scene button
  const newBtn = document.createElement('button');
  newBtn.className = 'scene-manager-panel-btn';
  newBtn.setAttribute('data-tooltip', 'New Scene');
  newBtn.innerHTML = newSceneIcon;
  newBtn.addEventListener('click', handleNewScene);

  // Export All button
  const exportBtn = document.createElement('button');
  exportBtn.className = 'scene-manager-panel-btn';
  exportBtn.setAttribute('data-tooltip', 'Export All Scenes');
  exportBtn.innerHTML = exportIcon;
  exportBtn.addEventListener('click', handleExportAll);

  panel.appendChild(newBtn);
  panel.appendChild(exportBtn);

  document.body.appendChild(panel);
}

// Handle New Scene button click
function handleNewScene() {
  if (!confirm('Start a new scene? Make sure to save your current work first.')) {
    return;
  }
  clearExcalidraw();
  chrome.storage.local.set({ activeSceneId: null });
  chrome.runtime.sendMessage({ action: 'clearActiveScene' });
}

// Handle Export All button click
async function handleExportAll() {
  try {
    const data = await chrome.storage.local.get(['scenes']);
    const scenes = Object.values(data.scenes || {});

    if (scenes.length === 0) {
      alert('No scenes to export. Save some scenes first using the extension popup.');
      return;
    }

    await exportScenesAsZip(scenes);
  } catch (error) {
    console.error('Error exporting scenes:', error);
    alert('Error exporting scenes: ' + error.message);
  }
}

// Export scenes as zip file
async function exportScenesAsZip(scenes) {
  try {
    const zip = new JSZip();

    for (const scene of scenes) {
      const excalidrawFile = convertToExcalidrawFile(scene);
      const fileName = sanitizeFileName(scene.name) + '.excalidraw';
      zip.file(fileName, JSON.stringify(excalidrawFile, null, 2));
    }

    const blob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(blob, 'excalidraw-scenes.zip');
  } catch (error) {
    console.error('Error creating zip:', error);
    alert('Error creating zip file.');
  }
}

// Convert scene data to proper .excalidraw file format
function convertToExcalidrawFile(scene) {
  const elements = JSON.parse(scene.data['excalidraw'] || '[]');
  let appState = { gridSize: null, viewBackgroundColor: '#ffffff' };

  if (scene.data['excalidraw-state']) {
    try {
      const state = JSON.parse(scene.data['excalidraw-state']);
      appState = {
        gridSize: state.gridSize ?? null,
        viewBackgroundColor: state.viewBackgroundColor ?? '#ffffff'
      };
    } catch (e) {}
  }

  return {
    type: 'excalidraw',
    version: 2,
    source: 'https://excalidraw.com',
    elements: elements,
    appState: appState,
    files: {}
  };
}

// Sanitize filename
function sanitizeFileName(name) {
  return name.replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, ' ').trim().substring(0, 200);
}

// Download blob as file
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Initialize left panel when page loads
function initLeftPanel() {
  // Wait for Excalidraw to load (check for main UI elements)
  const checkInterval = setInterval(() => {
    const excalidrawContainer = document.querySelector('.excalidraw-container, .excalidraw');
    if (excalidrawContainer) {
      clearInterval(checkInterval);
      createLeftPanel();
    }
  }, 500);

  // Stop checking after 10 seconds
  setTimeout(() => clearInterval(checkInterval), 10000);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initLeftPanel);
} else {
  initLeftPanel();
}

console.log('Excalidraw Scene Manager: Content script loaded');
