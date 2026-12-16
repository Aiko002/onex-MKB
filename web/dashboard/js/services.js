// What the dashboard asks of this browser or the extension goes through here,
// on the same client modules the extension popup uses (src/): the local
// profile store, the extension messaging helpers. There is no backend.
//
//   - profile data stays on the device (localStorage here, chrome.storage in
//     the extension) and reaches the extension only by ONEXTAP_SYNC_DATA
//     (and comes back from it only by ONEXTAP_GET_PROFILES).

import { storage } from '@app/storage.js';
import { getActiveLegacyProfile, hasSavedProfile } from '@app/profileStore.js';
import { hasExtensionRuntime, readExtensionProfiles, syncProfileToExtension } from '@app/extensionClient.js';
import { log as baseLog } from '@app/logger.js';

const log = baseLog.child('dashboard');

// ---------- The user ----------

const AVATAR_KEY = (userId) => `onextap_avatar_${userId}`;
// No accounts: one local user per browser.
const LOCAL_USER_ID = 'local';

function nameFrom(profile) {
  const name = [profile?.firstName, profile?.lastName].map((s) => String(s || '').trim()).filter(Boolean).join(' ');
  return name || 'You';
}

/**
 * The user, as the dashboard shows them: from this browser's profile.
 */
export async function getCurrentUser() {
  const [profile, storedAvatar] = await Promise.all([
    getActiveLegacyProfile().catch(() => null),
    storage.get(AVATAR_KEY(LOCAL_USER_ID)).catch(() => null),
  ]);
  return {
    id: LOCAL_USER_ID,
    name: nameFrom(profile),
    nameFromAccount: false,
    email: profile?.email || '',
    // Everything Premium is unlocked: no plans without the server.
    plan: 'pro',
    credits: Infinity,
    avatarUrl: (typeof storedAvatar === 'string' && storedAvatar) || null,
    createdAt: null,
  };
}

// ---------- Avatar (kept on this device) ----------

const AVATAR_SIZE = 256;

function readImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That image could not be read.'));
    };
    img.src = url;
  });
}

/**
 * Crops the picture square, shrinks it to 256px and keeps it in this
 * browser's storage — like the profile, it never goes to a server. Resolves
 * with the image's data URL.
 */
export async function updateAvatar(file, userId) {
  const { img, url } = await readImage(file);
  try {
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const out = Math.min(AVATAR_SIZE, side);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = out;
    canvas.getContext('2d').drawImage(img,
      (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side,
      0, 0, out, out);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    await storage.setStrict(AVATAR_KEY(userId), dataUrl);
    return dataUrl;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- The extension ----------

/** True when this page can message an installed Onextap extension. */
export const hasExtension = () => hasExtensionRuntime();

/**
 * Pushes the active profile (the flat `user_profile` shape) to the extension
 * over ONEXTAP_SYNC_DATA, after asking which extension is there
 * (getExtensionInfo, docs/extension-protocol.md). Resolves with
 * `{ state, synced }`:
 *   state   'current', 'absent' (not sent), or null when there was no
 *           profile worth sending;
 *   synced  true only when a current extension confirmed it.
 * The extension's failures never throw: the local save this follows has
 * already happened.
 */
export async function syncToExtension(payload) {
  const profile = payload || await getActiveLegacyProfile();
  if (!profile) return { state: null, synced: false };
  const { state, synced } = await syncProfileToExtension(profile);
  return { state, synced };
}

/**
 * Takes the extension's profiles when this browser's dashboard holds none
 * worth keeping (no profile with a name, email, answer or cover letter):
 * after Log out, which clears ours and not the extension's, after cleared
 * site data, or on a first visit from another browser profile. Runs at boot,
 * before a workspace opens and makes a blank store. Extension 1.0.6 and later
 * (`profile-read`); with an older one the dashboard starts blank, and
 * syncProfileToExtension() keeps the blank profile from reaching it.
 * The extension's copy is the browser's, not the account's: the privacy page
 * says so. Never rejects.
 */
export async function restoreFromExtension() {
  const worthKeeping = (p) => hasSavedProfile(p) || p?.coverLetters?.length > 0;
  try {
    const store = await storage.get('onextap_profiles');
    const local = store?.profiles && typeof store.profiles === 'object'
      ? Object.values(store.profiles).map((p) => ({ ...p?.autofillData, vault: p?.savedAnswers, coverLetters: p?.coverLetters }))
      : [await storage.get('user_profile')];
    if (local.some(worthKeeping)) return;

    const copy = await readExtensionProfiles();
    if (!copy?.onextap_profiles && !copy?.user_profile) return;
    for (const [key, value] of Object.entries(copy)) {
      if (value) await storage.set(key, value);
      else await storage.remove(key);
    }
    log.info('profiles restored from the extension');
  } catch (err) {
    log.warn('Restore from the extension:', err);
  }
}

// ---------- First run ----------

export const tourSeen = {
  get: () => storage.get('onextap_tutorial_seen'),
  set: () => storage.set('onextap_tutorial_seen', true),
};
