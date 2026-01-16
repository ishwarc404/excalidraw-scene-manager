// Excalidraw Scene Manager - Background Service Worker
// Handles auto-save timer and coordination between popup and content script

const AUTO_SAVE_INTERVAL = 2 * 60 * 1000; // 2 minutes in milliseconds
const ALARM_NAME = 'excalidraw-auto-save';

// Set up auto-save alarm
chrome.alarms.create(ALARM_NAME, {
  periodInMinutes: 2
});

// Handle alarm for auto-save
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_NAME) {
    await performAutoSave();
  }
});

// Perform auto-save on active Excalidraw tab
async function performAutoSave() {
  try {
    // Get active scene ID
    const data = await chrome.storage.local.get(['activeSceneId']);

    if (!data.activeSceneId) {
      // No active scene, nothing to auto-save
      return;
    }

    // Find Excalidraw tab
    const tabs = await chrome.tabs.query({ url: 'https://excalidraw.com/*' });

    if (tabs.length === 0) {
      // No Excalidraw tab open
      return;
    }

    // Send auto-save message to the first Excalidraw tab
    const tab = tabs[0];

    try {
      await chrome.tabs.sendMessage(tab.id, {
        action: 'autoSave',
        sceneId: data.activeSceneId
      });
      console.log('Auto-save triggered for scene:', data.activeSceneId);
    } catch (error) {
      // Content script might not be ready, that's okay
      console.log('Could not auto-save:', error.message);
    }
  } catch (error) {
    console.error('Error in auto-save:', error);
  }
}

// Listen for messages from popup and content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.action) {
    case 'setActiveScene':
      // Active scene set, auto-save will pick it up
      console.log('Active scene set:', message.sceneId);
      break;

    case 'clearActiveScene':
      // Active scene cleared
      console.log('Active scene cleared');
      break;

    case 'contentScriptReady':
      // Content script is ready
      console.log('Content script ready on tab:', sender.tab?.id);
      break;

    case 'triggerAutoSave':
      // Manual trigger for auto-save (for testing)
      performAutoSave();
      break;
  }

  return false; // No async response needed
});

// When extension is installed or updated
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    console.log('Excalidraw Scene Manager installed');

    // Initialize storage structure
    chrome.storage.local.set({
      scenes: {},
      activeSceneId: null
    });
  } else if (details.reason === 'update') {
    console.log('Excalidraw Scene Manager updated to version', chrome.runtime.getManifest().version);
  }
});

console.log('Excalidraw Scene Manager: Background service worker started');
