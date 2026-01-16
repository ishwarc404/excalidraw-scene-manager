// DOM Elements
const notOnExcalidraw = document.getElementById('not-on-excalidraw');
const mainContent = document.getElementById('main-content');
const sceneNameInput = document.getElementById('scene-name');
const saveBtn = document.getElementById('save-btn');
const newSceneBtn = document.getElementById('new-scene-btn');
const exportAllBtn = document.getElementById('export-all-btn');
const scenesList = document.getElementById('scenes-list');
const statusMessage = document.getElementById('status-message');
const autoSaveIndicator = document.getElementById('auto-save-indicator');

// State
let currentTab = null;
let isOnExcalidraw = false;

// Initialize popup
document.addEventListener('DOMContentLoaded', async () => {
  await checkIfOnExcalidraw();
  if (isOnExcalidraw) {
    await loadScenesList();
    await updateAutoSaveStatus();
  }
});

// Check if we're on Excalidraw
async function checkIfOnExcalidraw() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTab = tab;

    if (tab.url && tab.url.includes('excalidraw.com')) {
      isOnExcalidraw = true;
      notOnExcalidraw.classList.add('hidden');
      mainContent.classList.remove('hidden');
    } else {
      isOnExcalidraw = false;
      notOnExcalidraw.classList.remove('hidden');
      mainContent.classList.add('hidden');
    }
  } catch (error) {
    console.error('Error checking tab:', error);
    showStatus('Error checking current tab', 'error');
  }
}

// Load and display saved scenes
async function loadScenesList() {
  try {
    const data = await chrome.storage.local.get(['scenes', 'activeSceneId']);
    const scenes = data.scenes || {};
    const activeSceneId = data.activeSceneId;

    const sceneArray = Object.values(scenes).sort((a, b) => b.updatedAt - a.updatedAt);

    if (sceneArray.length === 0) {
      scenesList.innerHTML = '<p class="no-scenes">No saved scenes yet</p>';
      return;
    }

    scenesList.innerHTML = sceneArray.map(scene => `
      <div class="scene-item ${scene.id === activeSceneId ? 'active' : ''}" data-id="${scene.id}">
        <div class="scene-info">
          <div class="scene-name">${escapeHtml(scene.name)}</div>
          <div class="scene-date">${formatDate(scene.updatedAt)}</div>
        </div>
        <button class="delete-btn" data-id="${scene.id}" title="Delete scene">✕</button>
      </div>
    `).join('');

    // Add click handlers for scene items
    scenesList.querySelectorAll('.scene-item').forEach(item => {
      item.addEventListener('click', (e) => {
        if (!e.target.classList.contains('delete-btn')) {
          loadScene(item.dataset.id);
        }
      });
    });

    // Add click handlers for delete buttons
    scenesList.querySelectorAll('.delete-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteScene(btn.dataset.id);
      });
    });
  } catch (error) {
    console.error('Error loading scenes:', error);
    showStatus('Error loading scenes', 'error');
  }
}

// Save current scene
saveBtn.addEventListener('click', async () => {
  const name = sceneNameInput.value.trim();
  if (!name) {
    showStatus('Please enter a scene name', 'error');
    sceneNameInput.focus();
    return;
  }

  saveBtn.disabled = true;
  showStatus('Saving...');

  try {
    // Get Excalidraw data from content script
    const response = await sendMessageToContentScript({ action: 'getExcalidrawData' });

    if (!response || !response.success) {
      throw new Error(response?.error || 'Failed to get Excalidraw data');
    }

    const sceneId = generateUUID();
    const now = Date.now();

    const scene = {
      id: sceneId,
      name: name,
      createdAt: now,
      updatedAt: now,
      data: response.data
    };

    // Save to storage
    const storageData = await chrome.storage.local.get(['scenes']);
    const scenes = storageData.scenes || {};
    scenes[sceneId] = scene;

    await chrome.storage.local.set({
      scenes: scenes,
      activeSceneId: sceneId
    });

    // Notify background script about active scene
    chrome.runtime.sendMessage({ action: 'setActiveScene', sceneId: sceneId });

    sceneNameInput.value = '';
    showStatus('Scene saved!', 'success');
    await loadScenesList();
    await updateAutoSaveStatus();
  } catch (error) {
    console.error('Error saving scene:', error);
    showStatus('Error saving scene: ' + error.message, 'error');
  } finally {
    saveBtn.disabled = false;
  }
});

// Load a scene
async function loadScene(sceneId) {
  showStatus('Loading...');

  try {
    const data = await chrome.storage.local.get(['scenes']);
    const scenes = data.scenes || {};
    const scene = scenes[sceneId];

    if (!scene) {
      throw new Error('Scene not found');
    }

    // Send scene data to content script
    const response = await sendMessageToContentScript({
      action: 'setExcalidrawData',
      data: scene.data
    });

    if (!response || !response.success) {
      throw new Error(response?.error || 'Failed to load scene');
    }

    // Update active scene
    await chrome.storage.local.set({ activeSceneId: sceneId });

    // Notify background script
    chrome.runtime.sendMessage({ action: 'setActiveScene', sceneId: sceneId });

    showStatus('Scene loaded!', 'success');
    await loadScenesList();
    await updateAutoSaveStatus();
  } catch (error) {
    console.error('Error loading scene:', error);
    showStatus('Error loading scene: ' + error.message, 'error');
  }
}

// Delete a scene
async function deleteScene(sceneId) {
  if (!confirm('Delete this scene? This cannot be undone.')) {
    return;
  }

  try {
    const data = await chrome.storage.local.get(['scenes', 'activeSceneId']);
    const scenes = data.scenes || {};

    delete scenes[sceneId];

    const updates = { scenes: scenes };

    // If deleting active scene, clear active scene
    if (data.activeSceneId === sceneId) {
      updates.activeSceneId = null;
      chrome.runtime.sendMessage({ action: 'clearActiveScene' });
    }

    await chrome.storage.local.set(updates);

    showStatus('Scene deleted', 'success');
    await loadScenesList();
    await updateAutoSaveStatus();
  } catch (error) {
    console.error('Error deleting scene:', error);
    showStatus('Error deleting scene', 'error');
  }
}

// Create new scene (clear canvas)
newSceneBtn.addEventListener('click', async () => {
  if (!confirm('Start a new scene? Make sure to save your current work first.')) {
    return;
  }

  showStatus('Creating new scene...');

  try {
    const response = await sendMessageToContentScript({ action: 'clearExcalidraw' });

    if (!response || !response.success) {
      throw new Error(response?.error || 'Failed to create new scene');
    }

    // Clear active scene
    await chrome.storage.local.set({ activeSceneId: null });
    chrome.runtime.sendMessage({ action: 'clearActiveScene' });

    showStatus('New scene created!', 'success');
    await loadScenesList();
    await updateAutoSaveStatus();
  } catch (error) {
    console.error('Error creating new scene:', error);
    showStatus('Error creating new scene: ' + error.message, 'error');
  }
});

// Update auto-save status display
async function updateAutoSaveStatus() {
  try {
    const data = await chrome.storage.local.get(['activeSceneId']);
    if (data.activeSceneId) {
      autoSaveIndicator.textContent = 'Active';
      autoSaveIndicator.classList.add('active');
    } else {
      autoSaveIndicator.textContent = 'Off (no active scene)';
      autoSaveIndicator.classList.remove('active');
    }
  } catch (error) {
    console.error('Error updating auto-save status:', error);
  }
}

// Send message to content script
async function sendMessageToContentScript(message) {
  try {
    const response = await chrome.tabs.sendMessage(currentTab.id, message);
    return response;
  } catch (error) {
    console.error('Error sending message to content script:', error);
    throw new Error('Cannot communicate with Excalidraw page. Try refreshing the page.');
  }
}

// Show status message
function showStatus(message, type = '') {
  statusMessage.textContent = message;
  statusMessage.className = 'status-message ' + type;

  if (type === 'success' || type === 'error') {
    setTimeout(() => {
      statusMessage.textContent = '';
      statusMessage.className = 'status-message';
    }, 3000);
  }
}

// Generate UUID
function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

// Format date
function formatDate(timestamp) {
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins} min ago`;
  if (diffHours < 24) return `${diffHours} hour${diffHours > 1 ? 's' : ''} ago`;
  if (diffDays < 7) return `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;

  return date.toLocaleDateString();
}

// Escape HTML to prevent XSS
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Handle Enter key in scene name input
sceneNameInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    saveBtn.click();
  }
});

// Export all scenes as zip
exportAllBtn.addEventListener('click', async () => {
  await exportAllScenes();
});

// Export all scenes function
async function exportAllScenes() {
  exportAllBtn.disabled = true;
  showStatus('Exporting...');

  try {
    const data = await chrome.storage.local.get(['scenes']);
    const scenes = Object.values(data.scenes || {});

    if (scenes.length === 0) {
      showStatus('No scenes to export', 'error');
      return;
    }

    const zip = new JSZip();

    for (const scene of scenes) {
      const excalidrawFile = convertToExcalidrawFile(scene);
      const fileName = sanitizeFileName(scene.name) + '.excalidraw';
      zip.file(fileName, JSON.stringify(excalidrawFile, null, 2));
    }

    const blob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(blob, 'excalidraw-scenes.zip');

    showStatus(`Exported ${scenes.length} scene${scenes.length > 1 ? 's' : ''}!`, 'success');
  } catch (error) {
    console.error('Error exporting scenes:', error);
    showStatus('Error exporting scenes: ' + error.message, 'error');
  } finally {
    exportAllBtn.disabled = false;
  }
}

// Convert scene data to proper .excalidraw file format
function convertToExcalidrawFile(scene) {
  // Parse the elements from localStorage data
  const elements = JSON.parse(scene.data['excalidraw'] || '[]');

  // Parse appState if available, or use defaults
  let appState = {};
  if (scene.data['excalidraw-state']) {
    try {
      const state = JSON.parse(scene.data['excalidraw-state']);
      // Only include relevant appState properties for the file
      appState = {
        gridSize: state.gridSize ?? null,
        viewBackgroundColor: state.viewBackgroundColor ?? '#ffffff'
      };
    } catch (e) {
      appState = { gridSize: null, viewBackgroundColor: '#ffffff' };
    }
  }

  // Return proper .excalidraw file structure
  return {
    type: 'excalidraw',
    version: 2,
    source: 'https://excalidraw.com',
    elements: elements,
    appState: appState,
    files: {}
  };
}

// Sanitize filename for safe file system use
function sanitizeFileName(name) {
  return name
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .substring(0, 200);
}

// Download a blob as a file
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
