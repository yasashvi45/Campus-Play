import { initializeApp, getApps, getApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import legacyFirebaseConfig from '../../firebase-applet-config.json';

function createAdminApp() {
  if (getApps().length) return getApp();

  const projectId = process.env['FIREBASE_PROJECT_ID']?.trim() || legacyFirebaseConfig.projectId;
  const clientEmail = process.env['FIREBASE_CLIENT_EMAIL']?.trim();
  const rawPrivateKey = process.env['FIREBASE_PRIVATE_KEY']?.trim();

  if (clientEmail && rawPrivateKey) {
    return initializeApp({
      projectId,
      credential: cert({
        projectId,
        clientEmail,
        privateKey: rawPrivateKey.replace(/\\n/g, '\n'),
      }),
    });
  }

  return initializeApp({ projectId });
}

export const adminAuth = getAuth(createAdminApp());
