import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { 
  getFirestore, 
  collection, 
  doc, 
  getDocs, 
  getDoc, 
  setDoc, 
  deleteDoc, 
  getDocFromServer 
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// Keep this extracted local preview separate from the configured cloud data.
const localPreview = import.meta.env.VITE_LOCAL_PREVIEW === 'true';

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const dbId = (firebaseConfig as any).firestoreDatabaseId || (firebaseConfig as any).databaseId;
export const db = dbId ? getFirestore(app, dbId) : getFirestore(app);
export const auth = getAuth(app);

// Test database connection directly without requiring anonymous authentication
if (!localPreview) testConnection();

// Validate Connection to Firestore (Skill Requirement)
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    console.log('[Firebase] Connection validated with Firestore server.');
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration. Client is offline.');
    }
  }
}

// Error Handling (Skill Requirement)
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Helper to recursively remove undefined values
function removeUndefinedProps(obj: any): any {
  if (Array.isArray(obj)) {
    return obj.map(removeUndefinedProps);
  } else if (obj !== null && typeof obj === 'object') {
    if (obj instanceof Date) return obj;
    if (obj.constructor && ['FieldValue', 'Timestamp'].includes(obj.constructor.name)) return obj;
    return Object.keys(obj).reduce((acc: any, key: string) => {
      if (obj[key] !== undefined) {
        acc[key] = removeUndefinedProps(obj[key]);
      }
      return acc;
    }, {});
  }
  return obj;
}

// Global generic Firestore operations for the SaaS database
export const firestoreService = {
  // Fetch all documents from a collection
  async getAll(colName: string): Promise<any[]> {
    try {
      if (localPreview) {
        return JSON.parse(localStorage.getItem(`billora_${colName}`) || '[]');
      }
      const snap = await getDocs(collection(db, colName));
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, colName);
      return [];
    }
  },

  // Set (add or overwrite) a document
  async set(colName: string, docId: string, data: any): Promise<void> {
    if (localPreview) return; // SaaSStore persists local changes in browser storage.
    try {
      const cleanData = removeUndefinedProps(data);
      const docRef = doc(db, colName, docId);
      await setDoc(docRef, cleanData);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `${colName}/${docId}`);
    }
  },

  // Delete a document
  async delete(colName: string, docId: string): Promise<void> {
    if (localPreview) return;
    try {
      const docRef = doc(db, colName, docId);
      await deleteDoc(docRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${colName}/${docId}`);
    }
  }
};
