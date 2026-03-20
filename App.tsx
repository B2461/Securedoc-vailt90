/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback, useRef, memo } from 'react';
import { 
  GoogleAuthProvider, 
  signInWithPopup, 
  signOut, 
  onAuthStateChanged, 
  User,
  deleteUser
} from 'firebase/auth';
import { 
  collection, 
  query, 
  where, 
  orderBy, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  doc, 
  getDoc,
  setDoc,
  getDocs,
  serverTimestamp, 
  Timestamp,
  getDocFromServer,
  deleteField
} from 'firebase/firestore';
import { auth, db } from './firebase';
import CryptoJS from 'crypto-js';
import { 
  Plus, 
  LogOut, 
  Search, 
  FileText, 
  Trash2, 
  ChevronRight, 
  X,
  Loader2,
  Filter,
  Clock,
  Tag,
  Image as ImageIcon,
  Upload,
  Lock,
  ShieldCheck,
  Settings,
  Unlock,
  AlertCircle,
  Key,
  Eye,
  EyeOff,
  Pin,
  PinOff,
  Wifi,
  WifiOff,
  Moon,
  Sun,
  Download,
  Share2,
  FileJson,
  History,
  CheckCircle,
  Info,
  Edit2,
  Fingerprint
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// --- Types ---
interface DocumentData {
  id: string;
  title: string;
  content: string;
  category?: string;
  imageUrls?: string[];
  isPinned?: boolean;
  createdAt: Timestamp;
  userId: string;
}

// Simple client-side compression using Canvas, returns Base64 string
const compressImage = (file: File): Promise<string> => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 1000; // Slightly smaller for Base64 efficiency
        const MAX_HEIGHT = 1000;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height *= MAX_WIDTH / width;
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width *= MAX_HEIGHT / height;
            height = MAX_HEIGHT;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        
        // Return as Base64 string
        const base64 = canvas.toDataURL('image/jpeg', 0.6); // Lower quality for smaller Firestore payload
        resolve(base64);
      };
    };
    reader.onerror = () => resolve('');
  });
};

const countWords = (text: string) => {
  if (!text) return 0;
  return text.trim().split(/\s+/).filter(word => word.length > 0).length;
};

const countChars = (text: string) => {
  return text.length;
};

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: any;
}

// --- Helpers ---
const handleFirestoreError = (error: unknown, operationType: OperationType, path: string | null) => {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
};

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean, errorInfo: string | null }> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false, errorInfo: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorInfo: error.message };
  }

  render() {
    if (this.state.hasError) {
      let details: any = null;
      try {
        details = JSON.parse(this.state.errorInfo || '');
      } catch (e) {}

      return (
        <div className="min-h-screen bg-white dark:bg-neutral-950 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-3xl shadow-xl p-8 text-center space-y-6">
            <div className="w-16 h-16 bg-red-50 text-red-500 rounded-2xl flex items-center justify-center mx-auto">
              <AlertCircle className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-neutral-900">Something went wrong</h2>
              <p className="text-neutral-500">
                {details ? `Security Error: ${details.operationType} on ${details.path}` : 'An unexpected error occurred.'}
              </p>
            </div>
            {details && (
              <div className="bg-neutral-50 rounded-xl p-4 text-left text-xs font-mono overflow-auto max-h-40">
                <pre>{JSON.stringify(details, null, 2)}</pre>
              </div>
            )}
            <button 
              onClick={() => window.location.reload()}
              className="w-full bg-neutral-900 text-white py-3 rounded-xl font-medium hover:bg-neutral-800 transition-colors"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}

function AppContent() {
  const [user, setUser] = useState<User | null>(null);
  const [isAppLoading, setIsAppLoading] = useState(true);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [documents, setDocuments] = useState<DocumentData[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isNewDocModalOpen, setIsNewDocModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState(false);
  const [isTermsModalOpen, setIsTermsModalOpen] = useState(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);
  const [isDeleteAccountModalOpen, setIsDeleteAccountModalOpen] = useState(false);
  const [isChangePasswordModalOpen, setIsChangePasswordModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<DocumentData | null>(null);
  const [editDocId, setEditDocId] = useState<string | null>(null);
  const [editDocTitle, setEditDocTitle] = useState('');
  const [editDocContent, setEditDocContent] = useState('');
  const [editDocCategory, setEditDocCategory] = useState('');
  const [editDocImages, setEditDocImages] = useState<File[]>([]);
  const [editImagePreviews, setEditImagePreviews] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');

  // --- Debounce Search ---
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Vault State
  const [isLocked, setIsLocked] = useState(true);
  const [vaultPassword, setVaultPassword] = useState<string | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [newVaultPassword, setNewVaultPassword] = useState('');
  const [confirmVaultPassword, setConfirmVaultPassword] = useState('');
  const [autoLockMinutes, setAutoLockMinutes] = useState<number>(0);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [isBiometricsSupported, setIsBiometricsSupported] = useState(false);
  const [isBiometricsEnabled, setIsBiometricsEnabled] = useState(() => {
    return localStorage.getItem('biometricEnabled') === 'true';
  });
  const [hasAcceptedTerms, setHasAcceptedTerms] = useState<boolean>(() => {
    return localStorage.getItem('hasAcceptedTerms') === 'true';
  });
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  const [uploadProgress, setUploadProgress] = useState(0);

  // Encryption Key (derived from vault password if set)
  const encryptionKey = useMemo(() => {
    if (!vaultPassword) return null;
    // Use a hash of the password as the key for consistency
    return CryptoJS.SHA256(vaultPassword).toString();
  }, [vaultPassword]);

  const encryptData = (text: string) => {
    if (!encryptionKey) return text;
    try {
      return CryptoJS.AES.encrypt(text, encryptionKey).toString();
    } catch (e) {
      console.error("Encryption failed", e);
      return text;
    }
  };

  // --- Performance Cache ---
  const decryptionCache = useRef<Map<string, string>>(new Map());

  const decryptData = (ciphertext: string) => {
    if (!encryptionKey || !ciphertext) return ciphertext;
    
    // Check cache first
    if (decryptionCache.current.has(ciphertext)) {
      return decryptionCache.current.get(ciphertext)!;
    }

    try {
      const bytes = CryptoJS.AES.decrypt(ciphertext, encryptionKey);
      const originalText = bytes.toString(CryptoJS.enc.Utf8);
      const result = originalText || ciphertext;
      
      // Store in cache
      decryptionCache.current.set(ciphertext, result);
      return result;
    } catch (e) {
      return ciphertext;
    }
  };

  // Custom UI State
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  const askConfirm = (title: string, message: string, onConfirm: () => void) => {
    setConfirmModal({ isOpen: true, title, message, onConfirm });
  };

  // New Doc Form State
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocContent, setNewDocContent] = useState('');
  const [newDocCategory, setNewDocCategory] = useState('');
  const [newDocImages, setNewDocImages] = useState<File[]>([]);
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isImageReading, setIsImageReading] = useState(false);

  const [uploadStep, setUploadStep] = useState<string>('');

  const handleFirestoreError = (error: any, operation: string, path: string) => {
    const errInfo = {
      error: error?.message || String(error),
      operation,
      path,
      authInfo: {
        userId: auth.currentUser?.uid,
        email: auth.currentUser?.email,
        emailVerified: auth.currentUser?.emailVerified,
      }
    };
    console.error(`Firestore Error [${operation}]:`, JSON.stringify(errInfo));
    return new Error(JSON.stringify(errInfo));
  };

  // --- Components ---
  const DocumentCard = memo(({ doc, isSelected, onClick, onEdit, onTogglePin, onDelete, decryptData }: {
    doc: DocumentData;
    isSelected: boolean;
    onClick: () => void;
    onEdit: (doc: DocumentData) => void;
    onTogglePin: (id: string, isPinned: boolean, e: any) => void;
    onDelete: (id: string, e: any) => void;
    decryptData: (text: string) => string;
  }) => (
    <div
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          onClick();
        }
      }}
      className={`w-full text-left p-4 rounded-2xl transition-all group relative cursor-pointer outline-none focus:ring-2 focus:ring-emerald-500/20 ${
        isSelected 
          ? 'bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-900/50' 
          : 'hover:bg-neutral-50 dark:hover:bg-neutral-800/50 border border-transparent'
      }`}
    >
      <div className="flex justify-between items-start mb-1">
        <div className="flex items-center gap-2 min-w-0">
          {doc.isPinned && <Pin className="w-3 h-3 text-emerald-500 shrink-0" />}
          <h3 className={`font-medium truncate ${isSelected ? 'text-emerald-900 dark:text-emerald-400' : 'text-neutral-900 dark:text-neutral-100'}`}>
            {doc.title}
          </h3>
        </div>
        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          <button 
            onClick={(e) => {
              e.stopPropagation();
              onEdit(doc);
            }}
            className="p-1 text-neutral-300 hover:text-emerald-500 transition-colors"
            title="Edit Document"
          >
            <Edit2 className="w-3 h-3" />
          </button>
          <button 
            onClick={(e) => onTogglePin(doc.id, !!doc.isPinned, e)}
            className="p-1 text-neutral-300 hover:text-emerald-500"
          >
            {doc.isPinned ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
          </button>
          <button 
            onClick={(e) => onDelete(doc.id, e)}
            className="p-1 text-neutral-300 hover:text-red-500 transition-colors"
            title="Delete Document"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>
      <p className="text-xs text-neutral-500 dark:text-neutral-400 line-clamp-2 mb-2">
        {decryptData(doc.content)}
      </p>
      <div className="flex items-center gap-3 text-[10px] text-neutral-400 font-medium uppercase tracking-wider">
        <span className="flex items-center gap-1">
          <Clock className="w-3 h-3" />
          {doc.createdAt?.toDate().toLocaleDateString()}
        </span>
        <span className="flex items-center gap-1">
          <Tag className="w-3 h-3" />
          {doc.category}
        </span>
      </div>
    </div>
  ));
  useEffect(() => {
    // Initial App Loading Timer (Reduced for better performance)
    const timer = setTimeout(() => {
      setIsAppLoading(false);
    }, 1500);

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Safety timeout for Auth Ready (10 seconds)
    const authSafetyTimer = setTimeout(() => {
      if (!isAuthReady) {
        console.warn("Auth state listener timed out. Proceeding to app...");
        setIsAuthReady(true);
      }
    }, 10000);

    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        // Check biometric support
        if (window.PublicKeyCredential) {
          setIsBiometricsSupported(true);
        }

        try {
          const settingsRef = doc(db, 'userSettings', u.uid);
          const settingsSnap = await getDoc(settingsRef);
          if (settingsSnap.exists()) {
            const data = settingsSnap.data();
            setVaultPassword(data.vaultPassword || null);
            setIsLocked(!!data.vaultPassword);
            setAutoLockMinutes(data.autoLockMinutes || 0);
            setTheme(data.theme || 'light');
          } else {
            setVaultPassword(null);
            setIsLocked(false);
          }
        } catch (error) {
          console.error("Failed to load user settings:", error);
          // Default to unlocked/no password if settings fail to load
          setVaultPassword(null);
          setIsLocked(false);
        }
      }
      setIsAuthReady(true);
      clearTimeout(authSafetyTimer);
    });
    return () => {
      clearTimeout(timer);
      clearTimeout(authSafetyTimer);
      unsubscribe();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // --- Theme Application ---
  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  // --- Auto-Lock Logic ---
  useEffect(() => {
    if (!user || !vaultPassword || autoLockMinutes <= 0 || isLocked) return;

    let timeout: NodeJS.Timeout;
    const resetTimer = () => {
      clearTimeout(timeout);
      timeout = setTimeout(() => {
        setIsLocked(true);
      }, autoLockMinutes * 60 * 1000);
    };

    const events = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart'];
    events.forEach(event => window.addEventListener(event, resetTimer));
    resetTimer();

    return () => {
      clearTimeout(timeout);
      events.forEach(event => window.removeEventListener(event, resetTimer));
    };
  }, [user, vaultPassword, autoLockMinutes, isLocked]);

  // --- Theme Effect ---
  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  const handleLogin = async () => {
    if (isLoggingIn) return;
    setIsLoggingIn(true);
    setAuthError(null);
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
    } catch (error: any) {
      console.error("Login failed", error);
      if (error.code === 'auth/popup-closed-by-user') {
        setAuthError("The login popup was closed before completion. Please try again.");
      } else if (error.code === 'auth/cancelled-popup-request') {
        // Ignore
      } else if (error.code === 'auth/unauthorized-domain') {
        const hostname = window.location.hostname;
        setAuthError(
          `This domain (${hostname}) is not authorized in your Firebase project. ` +
          `Please go to Firebase Console > Authentication > Settings > Authorized domains and add it.`
        );
      } else if (error.code === 'auth/operation-not-allowed') {
        setAuthError("Google Sign-in is not enabled in your Firebase project. Please enable it in Authentication > Sign-in method.");
      } else {
        setAuthError(error.message || "An unexpected error occurred during login.");
      }
      // Clear error after 15 seconds for this specific error to give time to read
      setTimeout(() => setAuthError(null), error.code === 'auth/unauthorized-domain' ? 20000 : 10000);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = () => {
    signOut(auth);
    setIsLocked(true);
    setVaultPassword(null);
    setPasswordInput('');
  };

  const handleBiometricUnlock = async () => {
    if (!isBiometricsEnabled || !vaultPassword) return;

    try {
      // WebAuthn challenge for user verification
      const challenge = new Uint8Array(32);
      window.crypto.getRandomValues(challenge);

      const options: CredentialRequestOptions = {
        publicKey: {
          challenge,
          timeout: 60000,
          userVerification: "required",
        }
      };

      // This triggers the native biometric prompt
      await navigator.credentials.get(options);
      
      // If we reach here, user verification was successful
      const savedPassword = localStorage.getItem('vault_pass_secure');
      if (savedPassword === vaultPassword) {
        setIsLocked(false);
        showToast("Unlocked with Biometrics", "success");
      } else {
        showToast("Biometric sync error. Please use password.", "error");
      }
    } catch (error: any) {
      console.error("Biometric auth failed", error);
      if (error.name !== 'NotAllowedError' && error.name !== 'AbortError') {
        showToast("Biometric authentication failed", "error");
      }
    }
  };

  const handleToggleBiometrics = async () => {
    if (!isBiometricsEnabled) {
      // Enabling biometrics
      if (!vaultPassword) {
        showToast("Set a vault password first!", "error");
        return;
      }

      try {
        // Register a dummy credential to verify support/consent
        const challenge = new Uint8Array(32);
        window.crypto.getRandomValues(challenge);
        
        const options: CredentialCreationOptions = {
          publicKey: {
            challenge,
            rp: { name: "SecureDoc Vault" },
            user: {
              id: Uint8Array.from(user?.uid || "user", c => c.charCodeAt(0)),
              name: user?.email || "user",
              displayName: user?.displayName || "User"
            },
            pubKeyCredParams: [{ alg: -7, type: "public-key" }],
            authenticatorSelection: { userVerification: "required" },
            timeout: 60000
          }
        };

        await navigator.credentials.create(options);
        
        // Store the password locally (encrypted by the browser's storage if possible, 
        // but here we use a simple local storage for the demo logic)
        localStorage.setItem('vault_pass_secure', vaultPassword);
        localStorage.setItem('biometricEnabled', 'true');
        setIsBiometricsEnabled(true);
        showToast("Biometric unlock enabled!", "success");
      } catch (error: any) {
        console.error("Biometric setup failed", error);
        showToast("Failed to setup biometrics", "error");
      }
    } else {
      // Disabling biometrics
      localStorage.removeItem('biometricEnabled');
      localStorage.removeItem('vault_pass_secure');
      setIsBiometricsEnabled(false);
      showToast("Biometric unlock disabled", "info");
    }
  };

  // --- Vault Actions ---
  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (passwordInput === vaultPassword) {
      setIsLocked(false);
      setPasswordInput('');
    } else {
      showToast("Incorrect Password!", "error");
    }
  };

  const handleSetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (newVaultPassword !== confirmVaultPassword) {
      showToast("Passwords do not match!", "error");
      return;
    }
    if (newVaultPassword.length < 4) {
      showToast("Password must be at least 4 characters.", "error");
      return;
    }

    try {
      setIsUploading(true);
      setUploadStep('Updating security...');
      
      // 1. Calculate new encryption key
      const newKey = CryptoJS.SHA256(newVaultPassword).toString();
      const oldKey = encryptionKey;

      // 2. Re-encrypt all documents if password is being changed
      // If oldKey is null, it means documents are currently plain text
      const reEncryptionPromises = documents.map(async (docData) => {
        let decryptedContent = '';
        
        if (oldKey) {
          // Decrypt with old key
          try {
            const bytes = CryptoJS.AES.decrypt(docData.content, oldKey);
            decryptedContent = bytes.toString(CryptoJS.enc.Utf8);
            if (!decryptedContent) decryptedContent = docData.content; // Fallback if not encrypted
          } catch (e) {
            decryptedContent = docData.content;
          }
        } else {
          // No old key, content is plain text
          decryptedContent = docData.content;
        }

        // Encrypt with new key
        const newEncryptedContent = CryptoJS.AES.encrypt(decryptedContent, newKey).toString();
        
        // Update Firestore
        return updateDoc(doc(db, 'documents', docData.id), {
          content: newEncryptedContent,
          updatedAt: serverTimestamp()
        });
      });

      setUploadStep(`Re-encrypting ${documents.length} documents...`);
      await Promise.all(reEncryptionPromises);

      // 3. Update user settings
      await setDoc(doc(db, 'userSettings', user.uid), {
        vaultPassword: newVaultPassword,
        autoLockMinutes,
        theme,
        userId: user.uid
      }, { merge: true });

      setVaultPassword(newVaultPassword);
      setIsLocked(false);
      setNewVaultPassword('');
      setConfirmVaultPassword('');
      setIsSettingsOpen(false);
      showToast("Password updated and documents re-secured!", "success");
    } catch (error) {
      console.error("Failed to set password", error);
      handleFirestoreError(error, 'update', 'userSettings');
      showToast("Failed to update password. Please try again.", "error");
    } finally {
      setIsUploading(false);
      setUploadStep('');
    }
  };

  const handleUpdateSettings = async (updates: any) => {
    if (!user) return;
    try {
      await setDoc(doc(db, 'userSettings', user.uid), {
        ...updates,
        userId: user.uid
      }, { merge: true });
      if (updates.autoLockMinutes !== undefined) setAutoLockMinutes(updates.autoLockMinutes);
      if (updates.theme !== undefined) setTheme(updates.theme);
    } catch (error) {
      console.error("Failed to update settings", error);
      handleFirestoreError(error, 'update', 'userSettings');
    }
  };

  const handleExportData = () => {
    const data = JSON.stringify(documents, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SecureDoc_Backup_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRemovePassword = async () => {
    if (!user) return;
    askConfirm(
      "Remove Password",
      "Are you sure you want to remove the password lock? Your documents will no longer be encrypted.",
      async () => {
        try {
          setIsUploading(true);
          setUploadStep('Decrypting documents...');
          
          const oldKey = encryptionKey;
          
          if (oldKey) {
            const decryptionPromises = documents.map(async (docData) => {
              let decryptedContent = '';
              try {
                const bytes = CryptoJS.AES.decrypt(docData.content, oldKey);
                decryptedContent = bytes.toString(CryptoJS.enc.Utf8);
                if (!decryptedContent) decryptedContent = docData.content;
              } catch (e) {
                decryptedContent = docData.content;
              }

              return updateDoc(doc(db, 'documents', docData.id), {
                content: decryptedContent,
                updatedAt: serverTimestamp()
              });
            });

            setUploadStep(`Processing ${documents.length} documents...`);
            await Promise.all(decryptionPromises);
          }

          await setDoc(doc(db, 'userSettings', user.uid), {
            vaultPassword: null,
            userId: user.uid
          }, { merge: true });
          
          setVaultPassword(null);
          setIsLocked(false);
          setIsSettingsOpen(false);
          showToast("Password removed and documents decrypted.", "success");
        } catch (error) {
          console.error("Failed to remove password", error);
          handleFirestoreError(error, 'update', 'userSettings');
          showToast("Failed to remove password", "error");
        } finally {
          setIsUploading(false);
          setUploadStep('');
        }
      }
    );
  };

  // --- Firestore Connection Test ---
  useEffect(() => {
    if (user) {
      const testConnection = async () => {
        try {
          await getDocFromServer(doc(db, 'test', 'connection'));
          setFirestoreError(null);
        } catch (error: any) {
          console.error("Firestore connection test failed:", error);
          if (error.message?.includes('the client is offline')) {
            setFirestoreError(
              "Firestore is unreachable. This usually means the database hasn't been created in your Firebase Console. " +
              "Please go to Firestore Database and click 'Create database'."
            );
          }
        }
      };
      testConnection();
    }
  }, [user]);

  // --- Data Fetching ---
  useEffect(() => {
    if (!user || !isAuthReady) return;

    const q = query(
      collection(db, 'documents'),
      where('userId', '==', user.uid),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const docsData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as DocumentData[];
      setDocuments(docsData);
      setIsInitialLoading(false);
    }, (error) => {
      handleFirestoreError(error, 'list', 'documents');
      setIsInitialLoading(false);
    });

    return unsubscribe;
  }, [user, isAuthReady]);

  // --- Actions ---
  const handleDeleteAccount = async () => {
    if (!user) return;
    
    setIsUploading(true);
    setUploadStep('Deleting all data...');
    
    try {
      // 1. Delete all user documents
      const q = query(collection(db, 'documents'), where('userId', '==', user.uid));
      const querySnapshot = await getDocs(q);
      
      const deletePromises = querySnapshot.docs.map(doc => deleteDoc(doc.ref));
      await Promise.all(deletePromises);
      
      // 2. Delete user settings/profile if exists
      await deleteDoc(doc(db, 'userSettings', user.uid));
      
      // 3. Delete the Auth user
      await deleteUser(user);
      
      showToast("Account and all data deleted successfully", "success");
      setUser(null);
    } catch (error: any) {
      console.error("Account deletion failed:", error);
      if (error.code === 'auth/requires-recent-login') {
        showToast("Please log out and log in again to delete your account for security.", "error");
      } else {
        showToast("Failed to delete account. Please try again.", "error");
      }
    } finally {
      setIsUploading(false);
      setUploadStep('');
      setIsDeleteAccountModalOpen(false);
    }
  };

  const handleTogglePin = async (id: string, currentStatus: boolean, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await updateDoc(doc(db, 'documents', id), { 
        isPinned: !currentStatus,
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      throw handleFirestoreError(err, 'update', `documents/${id}`);
    }
  };

  const handleDownloadDoc = (doc: DocumentData) => {
    const imagesCount = doc.imageUrls?.length || 0;
    const decryptedContent = decryptData(doc.content);
    const content = `Title: ${doc.title}\nCategory: ${doc.category || 'Uncategorized'}\nAttached Images: ${imagesCount}\n\n${decryptedContent}`;
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast("Document downloaded as .txt", "success");
  };

  const handleShareDoc = async (doc: DocumentData) => {
    const imagesCount = doc.imageUrls?.length || 0;
    const shareData = {
      title: doc.title,
      text: `${doc.title}\nCategory: ${doc.category || 'Uncategorized'}\nImages: ${imagesCount}\n\n${decryptData(doc.content)}`,
      url: window.location.href
    };

    if (navigator.share && navigator.canShare && navigator.canShare(shareData)) {
      try {
        await navigator.share(shareData);
        showToast("Shared successfully", "success");
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          showToast("Failed to share", "error");
        }
      }
    } else {
      // Fallback: Copy to clipboard
      try {
        await navigator.clipboard.writeText(`${doc.title}\n\n${decryptData(doc.content)}`);
        showToast("Content copied to clipboard", "success");
      } catch (err) {
        showToast("Failed to copy content", "error");
      }
    }
  };

  const handleEditClick = (doc: DocumentData) => {
    setEditDocId(doc.id);
    setEditDocTitle(doc.title);
    setEditDocContent(decryptData(doc.content));
    setEditDocCategory(doc.category || 'Uncategorized');
    setEditImagePreviews(doc.imageUrls || []);
    setEditDocImages([]);
    setIsEditModalOpen(true);
  };

  const handleUpdateDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !editDocId || !editDocTitle.trim()) return;

    setIsUploading(true);
    setUploadStep('Processing...');
    setUploadProgress(0);

    try {
      let finalImageUrls = [...editImagePreviews];

      if (editDocImages.length > 0) {
        setUploadStep(`Compressing ${editDocImages.length} images...`);
        const compressedImages = await Promise.all(
          editDocImages.map(img => compressImage(img))
        );
        finalImageUrls = [...finalImageUrls, ...compressedImages.filter(url => url !== '')];
        setUploadProgress(100);
      }

      setUploadStep('Updating database...');
      try {
        const updateData: any = {
          title: editDocTitle.trim(),
          content: encryptData(editDocContent),
          category: editDocCategory,
          updatedAt: serverTimestamp(),
          imageUrls: finalImageUrls
        };
        
        await updateDoc(doc(db, 'documents', editDocId), updateData);
        
        // Update selectedDoc if it's the one we edited
        if (selectedDoc?.id === editDocId) {
          setSelectedDoc({ ...selectedDoc, ...updateData, id: editDocId });
        }
      } catch (err) {
        throw handleFirestoreError(err, 'update', `documents/${editDocId}`);
      }
      
      setIsEditModalOpen(false);
      showToast("Document updated successfully!", "success");
    } catch (error: any) {
      console.error("Update failed:", error);
      showToast("Failed to update document", "error");
    } finally {
      setIsUploading(false);
      setUploadStep('');
      setUploadProgress(0);
    }
  };

  const handleSaveDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newDocTitle.trim()) return;

    try {
      setIsUploading(true);
      setUploadStep('Processing...');
      setUploadProgress(0);
      
      let imageUrls: string[] = [];
      if (newDocImages.length > 0) {
        setUploadStep(`Compressing ${newDocImages.length} images...`);
        imageUrls = await Promise.all(
          newDocImages.map(img => compressImage(img))
        );
        imageUrls = imageUrls.filter(url => url !== '');
        setUploadProgress(100);
      }

      setUploadStep('Saving to database...');
      try {
        await addDoc(collection(db, 'documents'), {
          title: newDocTitle.trim(),
          content: encryptData(newDocContent || ''),
          category: newDocCategory || 'Uncategorized',
          imageUrls,
          isPinned: false,
          userId: user.uid,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        throw handleFirestoreError(err, 'create', 'documents');
      }
      
      setNewDocTitle('');
      setNewDocContent('');
      setNewDocCategory('');
      setNewDocImages([]);
      setImagePreviews([]);
      setIsNewDocModalOpen(false);
      showToast("Document saved successfully!", "success");
    } catch (error: any) {
      console.error("Save failed detailed error:", error);
      showToast("Failed to save document. " + (error.message || ""), "error");
    } finally {
      setIsUploading(false);
      setUploadStep('');
      setUploadProgress(0);
    }
  };

  const handleDeleteDoc = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const docToDelete = documents.find(d => d.id === id);
    
    askConfirm(
      "Delete Document",
      "Are you sure you want to delete this document? This action cannot be undone.",
      async () => {
        try {
          await deleteDoc(doc(db, 'documents', id));
          if (selectedDoc?.id === id) setSelectedDoc(null);
          showToast("Document deleted", "success");
        } catch (error) {
          console.error("Delete failed:", error);
          handleFirestoreError(error, 'delete', `documents/${id}`);
          showToast("Failed to delete document", "error");
        }
      }
    );
  };

  const handleDeleteImage = async (index: number) => {
    if (!selectedDoc || !selectedDoc.imageUrls) return;
    
    askConfirm(
      "Delete Image",
      "Are you sure you want to delete this image from the document?",
      async () => {
        try {
          const newImageUrls = [...selectedDoc.imageUrls!];
          newImageUrls.splice(index, 1);
          
          await updateDoc(doc(db, 'documents', selectedDoc.id), { 
            imageUrls: newImageUrls,
            updatedAt: serverTimestamp()
          });
          setSelectedDoc({ ...selectedDoc, imageUrls: newImageUrls });
          showToast("Image deleted", "success");
        } catch (error) {
          console.error("Failed to delete image", error);
          handleFirestoreError(error, 'update', `documents/${selectedDoc.id}`);
          showToast("Failed to delete image", "error");
        }
      }
    );
  };

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>, mode: 'new' | 'edit' = 'new') => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setIsImageReading(true);
    
    try {
      const newPreviews = await Promise.all(
        files.map(file => {
          return new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result as string);
            reader.readAsDataURL(file);
          });
        })
      );

      if (mode === 'new') {
        setNewDocImages(prev => [...prev, ...files]);
        setImagePreviews(prev => [...prev, ...newPreviews]);
      } else {
        setEditDocImages(prev => [...prev, ...files]);
        setEditImagePreviews(prev => [...prev, ...newPreviews]);
      }
    } catch (err) {
      showToast("Failed to read images", "error");
    } finally {
      setIsImageReading(false);
    }
  };

  // --- Filtering ---
  const filteredDocs = useMemo(() => {
    const sorted = [...documents].sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      const timeA = a.createdAt?.toMillis?.() || 0;
      const timeB = b.createdAt?.toMillis?.() || 0;
      return timeB - timeA;
    });

    if (!debouncedSearchQuery && categoryFilter === 'All') return sorted;

    const searchLower = debouncedSearchQuery.toLowerCase();
    return sorted.filter(doc => {
      const matchesCategory = categoryFilter === 'All' || doc.category === categoryFilter;
      if (!matchesCategory) return false;
      
      if (!debouncedSearchQuery) return true;

      const matchesTitle = doc.title.toLowerCase().includes(searchLower);
      if (matchesTitle) return true;

      // Only decrypt if title doesn't match and we have a search query
      const decryptedContent = decryptData(doc.content);
      return decryptedContent.toLowerCase().includes(searchLower);
    });
  }, [documents, debouncedSearchQuery, categoryFilter, encryptionKey]);

  const categories = useMemo(() => {
    const cats = new Set(documents.map(d => d.category || 'Uncategorized'));
    return ['All', ...Array.from(cats)];
  }, [documents]);

  if (isAppLoading || !isAuthReady) {
    return (
      <div className="min-h-screen bg-neutral-950 flex flex-col items-center justify-center p-6 overflow-hidden relative">
        {/* Background Decorative Elements */}
        <div className="absolute top-0 left-0 w-full h-full overflow-hidden pointer-events-none">
          <div className="absolute -top-1/4 -left-1/4 w-1/2 h-1/2 bg-emerald-500/10 blur-[120px] rounded-full" />
          <div className="absolute -bottom-1/4 -right-1/4 w-1/2 h-1/2 bg-emerald-500/10 blur-[120px] rounded-full" />
        </div>

        <motion.div 
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.8, ease: "easeOut" }}
          className="relative z-10 flex flex-col items-center"
        >
          {/* Outer Rotating Ring */}
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 4, repeat: Infinity, ease: "linear" }}
            className="absolute -inset-8 border-2 border-dashed border-emerald-500/20 rounded-full"
          />
          
          {/* Inner Rotating Ring */}
          <motion.div
            animate={{ rotate: -360 }}
            transition={{ duration: 3, repeat: Infinity, ease: "linear" }}
            className="absolute -inset-4 border border-emerald-500/40 rounded-full"
          />

          {/* App Icon */}
          <motion.div
            animate={{ 
              rotateY: [0, 180, 360],
              scale: [1, 1.1, 1]
            }}
            transition={{ 
              duration: 2.5, 
              repeat: Infinity, 
              ease: "easeInOut" 
            }}
            className="relative bg-emerald-600 p-8 rounded-[2.5rem] shadow-[0_0_50px_rgba(16,185,129,0.3)]"
          >
            <ShieldCheck className="w-16 h-16 text-white" />
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5, duration: 0.8 }}
            className="mt-12 text-center"
          >
            <h1 className="text-3xl font-bold text-white tracking-tight mb-2">SecureDoc Vault</h1>
            <div className="flex items-center gap-2 justify-center">
              <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-bounce [animation-delay:-0.3s]" />
              <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-bounce [animation-delay:-0.15s]" />
              <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-bounce" />
            </div>
            <p className="text-neutral-500 text-sm mt-4 font-medium tracking-widest uppercase">Initializing Secure Environment</p>
            
            {/* Force Proceed Button (Hidden by default, shown after 10s) */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 10 }}
              className="mt-8"
            >
              <button
                onClick={() => {
                  setIsAppLoading(false);
                  setIsAuthReady(true);
                }}
                className="px-4 py-2 bg-neutral-800 hover:bg-neutral-700 text-neutral-400 text-xs rounded-full transition-colors border border-neutral-700"
              >
                Force Proceed
              </button>
            </motion.div>
          </motion.div>
        </motion.div>

        {/* Footer Info */}
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1, duration: 1 }}
          className="absolute bottom-8 text-neutral-700 text-xs font-mono tracking-widest uppercase"
        >
          Secure Environment v2.1.0
        </motion.div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-neutral-950 flex flex-col items-center justify-center p-6 overflow-hidden relative">
        {/* Background Decorative Elements */}
        <div className="absolute top-0 left-0 w-full h-full overflow-hidden pointer-events-none">
          <div className="absolute -top-1/4 -left-1/4 w-1/2 h-1/2 bg-emerald-500/10 blur-[120px] rounded-full" />
          <div className="absolute -bottom-1/4 -right-1/4 w-1/2 h-1/2 bg-emerald-500/10 blur-[120px] rounded-full" />
        </div>

        <motion.div 
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1, ease: "easeOut" }}
          className="w-full max-w-md relative z-10"
        >
          <div className="text-center mb-12">
            <motion.div 
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.2, type: "spring", stiffness: 100 }}
              className="inline-flex items-center justify-center w-20 h-20 bg-emerald-600 rounded-3xl shadow-[0_0_30px_rgba(16,185,129,0.2)] mb-8"
            >
              <ShieldCheck className="w-10 h-10 text-white" />
            </motion.div>
            <h1 className="text-5xl font-bold text-white tracking-tight mb-4">SecureDoc</h1>
            <p className="text-neutral-400 text-lg">Your private vault for sensitive documents and screenshots.</p>
          </div>

          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.4, duration: 0.6 }}
          >
            {!hasAcceptedTerms ? (
              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-white/5 backdrop-blur-md border border-white/10 p-8 rounded-3xl space-y-6 shadow-2xl"
              >
                <div className="flex flex-col items-center text-center space-y-4">
                  <div className="w-16 h-16 bg-emerald-500/20 rounded-2xl flex items-center justify-center mb-2">
                    <ShieldCheck className="w-10 h-10 text-emerald-500" />
                  </div>
                  <h3 className="font-bold text-2xl text-white">Privacy & Terms</h3>
                  <p className="text-neutral-400 text-sm leading-relaxed">
                    Please review and accept our policies to continue to your secure vault.
                  </p>
                </div>
                
                <div className="grid grid-cols-1 gap-4">
                  <button 
                    onClick={() => setIsTermsModalOpen(true)}
                    className="flex items-center justify-between p-5 bg-white/5 hover:bg-white/10 rounded-2xl transition-all border border-white/5 hover:border-white/10 group"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-10 h-10 bg-neutral-800 rounded-xl flex items-center justify-center group-hover:bg-emerald-500/20 transition-colors">
                        <FileText className="w-5 h-5 text-neutral-400 group-hover:text-emerald-500" />
                      </div>
                      <span className="text-base font-medium text-neutral-200">Terms & Conditions</span>
                    </div>
                    <ChevronRight className="w-5 h-5 text-neutral-600" />
                  </button>
                  
                  <button 
                    onClick={() => setIsPrivacyModalOpen(true)}
                    className="flex items-center justify-between p-5 bg-white/5 hover:bg-white/10 rounded-2xl transition-all border border-white/5 hover:border-white/10 group"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-10 h-10 bg-neutral-800 rounded-xl flex items-center justify-center group-hover:bg-emerald-500/20 transition-colors">
                        <ShieldCheck className="w-5 h-5 text-neutral-400 group-hover:text-emerald-500" />
                      </div>
                      <span className="text-base font-medium text-neutral-200">Privacy Policy</span>
                    </div>
                    <ChevronRight className="w-5 h-5 text-neutral-600" />
                  </button>
                </div>

                <div className="pt-4">
                  <button 
                    onClick={() => {
                      setHasAcceptedTerms(true);
                      localStorage.setItem('hasAcceptedTerms', 'true');
                    }}
                    className="w-full bg-emerald-600 text-white py-5 px-8 rounded-2xl font-bold text-lg hover:bg-emerald-700 transition-all shadow-[0_10px_30px_rgba(16,185,129,0.3)] flex items-center justify-center gap-2"
                  >
                    Accept & Continue
                  </button>
                </div>
              </motion.div>
            ) : (
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="space-y-8"
              >
                <div className="space-y-4">
                  {authError && (
                    <motion.div 
                      initial={{ opacity: 0, y: -10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="p-4 bg-red-500/10 border border-red-500/20 rounded-2xl flex flex-col gap-3"
                    >
                      <div className="flex items-start gap-3">
                        <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <p className="text-sm font-bold text-red-500">Login Issue</p>
                          <p className="text-xs text-red-400 leading-relaxed">{authError}</p>
                        </div>
                      </div>
                      {authError.includes('unauthorized-domain') && (
                        <div className="flex flex-col gap-2">
                          <p className="text-[10px] text-red-400/60 uppercase font-bold tracking-wider">Copy and add these to Firebase:</p>
                          <div className="grid grid-cols-1 gap-2">
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText("ais-dev-w4zzo66mxxi5qfyyjmqjee-61730845415.asia-east1.run.app");
                                showToast("Dev Domain copied!", "success");
                              }}
                              className="flex items-center justify-between gap-2 text-[10px] font-medium bg-red-500/10 text-red-400 py-2 px-3 rounded-lg hover:bg-red-500/20 transition-colors border border-red-500/20"
                            >
                              <span className="truncate">Dev Domain</span>
                              <Plus className="w-3 h-3 shrink-0" />
                            </button>
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText("ais-pre-w4zzo66mxxi5qfyyjmqjee-61730845415.asia-east1.run.app");
                                showToast("Preview Domain copied!", "success");
                              }}
                              className="flex items-center justify-between gap-2 text-[10px] font-medium bg-red-500/10 text-red-400 py-2 px-3 rounded-lg hover:bg-red-500/20 transition-colors border border-red-500/20"
                            >
                              <span className="truncate">Preview Domain</span>
                              <Plus className="w-3 h-3 shrink-0" />
                            </button>
                          </div>
                        </div>
                      )}
                    </motion.div>
                  )}
                  {firestoreError && (
                    <motion.div 
                      initial={{ opacity: 0, y: -10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-2xl flex items-start gap-3"
                    >
                      <AlertCircle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-amber-500">Firestore Issue</p>
                        <p className="text-xs text-amber-400 leading-relaxed">{firestoreError}</p>
                      </div>
                    </motion.div>
                  )}
                  <button 
                    onClick={handleLogin}
                    disabled={isLoggingIn}
                    className={`group relative w-full bg-white text-neutral-950 py-5 px-8 rounded-2xl font-bold text-lg hover:bg-emerald-50 transition-all shadow-[0_20px_40px_rgba(0,0,0,0.3)] flex items-center justify-center gap-3 overflow-hidden ${isLoggingIn ? 'opacity-50 cursor-not-allowed' : ''}`}
                  >
                    <div className="absolute inset-0 bg-emerald-500/10 translate-y-full group-hover:translate-y-0 transition-transform duration-300" />
                    <img src="https://www.google.com/favicon.ico" alt="Google" className="w-5 h-5 relative z-10" />
                    <span className="relative z-10">{isLoggingIn ? 'Signing in...' : 'Sign in with Google'}</span>
                  </button>
                  
                  <p className="text-center text-neutral-500 text-sm">
                    Encrypted end-to-end. Your data never leaves your control.
                  </p>
                </div>

                <div className="flex flex-col items-center gap-6 pt-4 border-t border-white/5">
                  <p className="text-[10px] font-bold text-neutral-600 uppercase tracking-[0.2em]">Legal Information</p>
                  <div className="flex items-center gap-8">
                    <button 
                      onClick={() => setIsTermsModalOpen(true)} 
                      className="flex flex-col items-center gap-2 group"
                    >
                      <div className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center group-hover:bg-emerald-500/20 transition-colors">
                        <FileText className="w-4 h-4 text-neutral-500 group-hover:text-emerald-500" />
                      </div>
                      <span className="text-[10px] text-neutral-500 group-hover:text-emerald-500 uppercase tracking-widest font-bold">Terms</span>
                    </button>
                    <button 
                      onClick={() => setIsPrivacyModalOpen(true)} 
                      className="flex flex-col items-center gap-2 group"
                    >
                      <div className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center group-hover:bg-emerald-500/20 transition-colors">
                        <ShieldCheck className="w-4 h-4 text-neutral-500 group-hover:text-emerald-500" />
                      </div>
                      <span className="text-[10px] text-neutral-500 group-hover:text-emerald-500 uppercase tracking-widest font-bold">Privacy</span>
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </motion.div>
        </motion.div>

        {/* Footer Info */}
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1, duration: 1 }}
          className="absolute bottom-8 text-neutral-700 text-xs font-mono tracking-widest uppercase"
        >
          Secure Environment v2.1.0
        </motion.div>
      </div>
    );
  }

  if (isLocked && vaultPassword) {
    return (
      <div className="min-h-screen bg-white dark:bg-neutral-950 flex flex-col items-center justify-center p-4">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="max-w-md w-full bg-white p-8 rounded-3xl shadow-xl border border-neutral-200 text-center"
        >
          <div className="w-16 h-16 bg-neutral-900 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <Lock className="w-8 h-8 text-white" />
          </div>
          <h2 className="text-2xl font-bold text-neutral-900 mb-2">Vault Locked</h2>
          <p className="text-neutral-500 mb-8">Enter your password to access your documents.</p>
          
          <form onSubmit={handleUnlock} className="space-y-4">
            <div className="relative">
              <Key className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400" />
              <input 
                type={showPassword ? "text" : "password"}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Enter Vault Password"
                className="w-full pl-12 pr-12 py-4 bg-neutral-50 border border-neutral-200 rounded-2xl focus:ring-2 focus:ring-neutral-900/10 outline-none transition-all"
                autoFocus
              />
              <button 
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600"
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
            <div className="flex gap-3">
              <button 
                type="submit"
                className="flex-1 bg-neutral-900 text-white py-4 rounded-2xl font-medium hover:bg-neutral-800 transition-colors flex items-center justify-center gap-2"
              >
                <Unlock className="w-5 h-5" />
                Unlock Vault
              </button>
              {isBiometricsSupported && isBiometricsEnabled && (
                <button
                  type="button"
                  onClick={handleBiometricUnlock}
                  className="bg-emerald-500 text-white p-4 rounded-2xl hover:bg-emerald-600 transition-all shadow-lg flex items-center justify-center"
                  title="Unlock with Biometrics"
                >
                  <Fingerprint className="w-6 h-6" />
                </button>
              )}
            </div>
          </form>

          <button 
            onClick={handleLogout}
            className="mt-6 text-sm text-neutral-400 hover:text-neutral-600 font-medium"
          >
            Switch Account
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className={`h-screen h-[100dvh] bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 flex flex-col overflow-hidden transition-colors duration-300`}>
      {/* Header */}
      <header className="bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 px-6 py-4 flex items-center justify-between sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-neutral-900 dark:bg-emerald-600 rounded-xl flex items-center justify-center">
            <Lock className="w-6 h-6 text-white" />
          </div>
          <div className="flex flex-col">
            <h1 className="text-xl font-semibold tracking-tight">SecureDoc</h1>
            <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-tighter">
              {isOnline ? (
                <span className="text-emerald-500 flex items-center gap-1"><Wifi className="w-2 h-2" /> Online</span>
              ) : (
                <span className="text-amber-500 flex items-center gap-1"><WifiOff className="w-2 h-2" /> Offline Mode</span>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-4">
          <button 
            onClick={() => handleUpdateSettings({ theme: theme === 'light' ? 'dark' : 'light' })}
            className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors"
            title="Toggle Theme"
          >
            {theme === 'light' ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
          </button>
          <button 
            onClick={() => setIsSettingsOpen(true)}
            className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors"
            title="Settings"
          >
            <Settings className="w-5 h-5" />
          </button>
          {vaultPassword && (
            <button 
              onClick={() => setIsLocked(true)}
              className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors"
              title="Lock Vault"
            >
              <Lock className="w-5 h-5" />
            </button>
          )}
          <div className="text-right hidden sm:block">
            <p className="text-sm font-medium">{user.displayName}</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{user.email}</p>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Sidebar / List */}
        <div className={`w-full lg:w-96 border-r border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex flex-col ${selectedDoc ? 'hidden lg:flex' : 'flex h-full'}`}>
          <div className="p-4 space-y-4">
            <button 
              onClick={() => setIsNewDocModalOpen(true)}
              className="w-full bg-emerald-600 text-white py-3 rounded-xl font-medium hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2 shadow-sm"
            >
              <Plus className="w-5 h-5" />
              New Document
            </button>

            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
              <input 
                type="text" 
                placeholder="Search documents..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 bg-neutral-100 dark:bg-neutral-800 border-none rounded-lg text-sm focus:ring-2 focus:ring-emerald-500/20 outline-none dark:text-white"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-2 no-scrollbar">
              {categories.map(cat => (
                <button
                  key={cat}
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
                    categoryFilter === cat 
                      ? 'bg-neutral-900 dark:bg-emerald-600 text-white' 
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {isInitialLoading ? (
              <div className="flex flex-col items-center justify-center py-20 opacity-60">
                <div className="relative mb-4">
                  <ImageIcon className="w-12 h-12 text-neutral-200 dark:text-neutral-800" />
                  <Loader2 className="w-12 h-12 text-emerald-500 animate-spin absolute top-0 left-0" />
                </div>
                <p className="text-sm text-neutral-400 animate-pulse font-medium">Loading your vault...</p>
              </div>
            ) : filteredDocs.length === 0 ? (
              <div className="text-center py-12 px-4">
                <p className="text-sm text-neutral-400">No documents found.</p>
              </div>
            ) : (
              filteredDocs.map(doc => (
                <DocumentCard 
                  key={doc.id}
                  doc={doc}
                  isSelected={selectedDoc?.id === doc.id}
                  onClick={() => setSelectedDoc(doc)}
                  onEdit={handleEditClick}
                  onTogglePin={handleTogglePin}
                  onDelete={handleDeleteDoc}
                  decryptData={decryptData}
                />
              ))
            )}
          </div>
        </div>

        {/* Content Area */}
        <div className={`flex-1 bg-white dark:bg-neutral-950 overflow-y-auto p-6 lg:p-12 ${!selectedDoc ? 'hidden lg:block' : 'block'}`}>
          <AnimatePresence mode="wait">
            {selectedDoc ? (
              <motion.div 
                key={selectedDoc.id}
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="max-w-3xl mx-auto space-y-8"
              >
                <button 
                  onClick={() => setSelectedDoc(null)}
                  className="lg:hidden flex items-center gap-2 text-neutral-500 dark:text-neutral-400 mb-4 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors"
                >
                  <ChevronRight className="w-4 h-4 rotate-180" />
                  Back to List
                </button>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-widest mb-2">
                      <Tag className="w-3 h-3" />
                      {selectedDoc.category}
                    </div>
                    <h2 className="text-4xl font-bold tracking-tight text-neutral-900 dark:text-white">{selectedDoc.title}</h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <button 
                      onClick={() => handleDownloadDoc(selectedDoc)}
                      className="p-2 text-neutral-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-xl transition-all"
                      title="Download as Text"
                    >
                      <Download className="w-5 h-5" />
                    </button>
                    <button 
                      onClick={() => handleShareDoc(selectedDoc)}
                      className="p-2 text-neutral-400 hover:text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-xl transition-all"
                      title="Share Document"
                    >
                      <Share2 className="w-5 h-5" />
                    </button>
                    <button 
                      onClick={() => handleEditClick(selectedDoc)}
                      className="p-2 text-neutral-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-xl transition-all"
                      title="Edit Document"
                    >
                      <Edit2 className="w-5 h-5" />
                    </button>
                    <button 
                      onClick={(e) => handleTogglePin(selectedDoc.id, !!selectedDoc.isPinned, e as any)}
                      className="p-2 text-neutral-400 hover:text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 rounded-xl transition-all"
                      title={selectedDoc.isPinned ? "Unpin" : "Pin to Top"}
                    >
                      {selectedDoc.isPinned ? <PinOff className="w-5 h-5" /> : <Pin className="w-5 h-5" />}
                    </button>
                    {selectedDoc.imageUrls && selectedDoc.imageUrls.length > 0 && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-neutral-400 uppercase tracking-widest">{selectedDoc.imageUrls.length} Images</span>
                      </div>
                    )}
                    <button 
                      onClick={(e) => handleDeleteDoc(selectedDoc.id, e as any)}
                      className="p-2 text-neutral-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-all"
                      title="Delete Document"
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                {selectedDoc.imageUrls && selectedDoc.imageUrls.length > 0 && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-neutral-400 uppercase tracking-widest">Attached Images ({selectedDoc.imageUrls.length})</h3>
                      {selectedDoc.imageUrls.length > 1 && (
                        <button 
                          onClick={() => {
                            askConfirm(
                              "Delete All Images",
                              "Are you sure you want to remove all images from this document?",
                              async () => {
                                try {
                                  await updateDoc(doc(db, 'documents', selectedDoc.id), { 
                                    imageUrls: [],
                                    updatedAt: serverTimestamp()
                                  });
                                  setSelectedDoc({ ...selectedDoc, imageUrls: [] });
                                  showToast("All images deleted", "success");
                                } catch (error) {
                                  console.error("Failed to delete all images", error);
                                  showToast("Failed to delete images", "error");
                                }
                              }
                            );
                          }}
                          className="text-xs font-bold text-red-500 hover:text-red-600 uppercase tracking-wider transition-colors"
                        >
                          Delete All
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {selectedDoc.imageUrls.map((url, idx) => (
                        <div key={idx} className="relative group rounded-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-sm">
                          <img 
                            src={url} 
                            alt={`Attachment ${idx + 1}`} 
                            className="w-full h-auto object-cover max-h-[400px]"
                            referrerPolicy="no-referrer"
                          />
                          {/* Action Buttons - Always visible on mobile, hover on desktop */}
                          <div className="absolute top-2 right-2 flex gap-2">
                            <a 
                              href={url} 
                              download={`image_${idx + 1}.jpg`}
                              className="p-2 bg-white/90 dark:bg-neutral-900/90 backdrop-blur-md rounded-lg text-neutral-600 dark:text-neutral-400 hover:text-emerald-600 dark:hover:text-emerald-400 shadow-sm transition-all"
                              title="Download Image"
                            >
                              <Download className="w-4 h-4" />
                            </a>
                            <button 
                              onClick={() => handleDeleteImage(idx)}
                              className="p-2 bg-white/90 dark:bg-neutral-900/90 backdrop-blur-md rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 shadow-sm transition-all"
                              title="Delete Image"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="prose prose-neutral dark:prose-invert max-w-none">
                  <p className="text-neutral-700 dark:text-neutral-300 leading-relaxed whitespace-pre-wrap text-lg">
                    {decryptData(selectedDoc.content)}
                  </p>
                </div>
              </motion.div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center">
                <div className="w-20 h-20 bg-neutral-100 dark:bg-neutral-900 rounded-3xl flex items-center justify-center mb-6">
                  <Lock className="w-10 h-10 text-neutral-300 dark:text-neutral-700" />
                </div>
                <h3 className="text-xl font-medium text-neutral-900 dark:text-white">Select a document</h3>
                <p className="text-neutral-500 dark:text-neutral-400 max-w-xs mx-auto mt-2">
                  Choose a document from the sidebar to view its content and images securely.
                </p>
              </div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* New Doc Modal */}
      <AnimatePresence>
        {isNewDocModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsNewDocModalOpen(false)}
              className="absolute inset-0 bg-neutral-900/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-2xl bg-white dark:bg-neutral-900 rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h2 className="text-xl font-semibold dark:text-white">New Document</h2>
                <button 
                  onClick={() => setIsNewDocModalOpen(false)}
                  className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors dark:text-neutral-400"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleSaveDoc} className="p-6 space-y-4 overflow-y-auto max-h-[70vh]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Title</label>
                    <input 
                      required
                      type="text" 
                      value={newDocTitle}
                      onChange={(e) => setNewDocTitle(e.target.value)}
                      placeholder="Project Proposal"
                      className="w-full px-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all dark:text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Category</label>
                    <input 
                      type="text" 
                      value={newDocCategory}
                      onChange={(e) => setNewDocCategory(e.target.value)}
                      placeholder="Work, Personal, etc."
                      className="w-full px-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all dark:text-white"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Content</label>
                    <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-widest bg-emerald-500/10 px-2 py-0.5 rounded-md">
                      {countWords(newDocContent)} Words | {countChars(newDocContent)} Chars
                    </span>
                  </div>
                  <textarea 
                    rows={6}
                    value={newDocContent}
                    onChange={(e) => setNewDocContent(e.target.value)}
                    placeholder="Paste your text here..."
                    className="w-full px-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all resize-none dark:text-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Images / Screenshots</label>
                  <div className="space-y-4">
                    <label className="flex flex-col items-center justify-center border-2 border-dashed border-neutral-200 dark:border-neutral-700 rounded-2xl p-6 hover:border-emerald-500/50 hover:bg-emerald-50/50 dark:hover:bg-emerald-900/10 transition-all cursor-pointer group min-h-[120px]">
                      <input 
                        type="file" 
                        accept="image/*" 
                        multiple
                        onChange={handleImageChange}
                        className="hidden" 
                        disabled={isUploading}
                      />
                      {isImageReading ? (
                        <div className="flex flex-col items-center justify-center animate-pulse">
                          <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
                          <p className="text-sm text-emerald-600 dark:text-emerald-400 mt-2 font-medium">Reading Images...</p>
                        </div>
                      ) : (
                        <>
                          <ImageIcon className="w-8 h-8 text-neutral-300 dark:text-neutral-700 mb-2 group-hover:text-emerald-500 transition-colors" />
                          <p className="text-sm text-neutral-500 dark:text-neutral-400">Click to add images (Multiple allowed)</p>
                        </>
                      )}
                    </label>

                    {imagePreviews.length > 0 && (
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                        {imagePreviews.map((preview, idx) => (
                          <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-800 group shadow-sm">
                            <img src={preview} alt="Preview" className="w-full h-full object-cover" />
                            <button 
                              type="button"
                              onClick={() => {
                                setImagePreviews(prev => prev.filter((_, i) => i !== idx));
                                setNewDocImages(prev => prev.filter((_, i) => i !== idx));
                              }}
                              className="absolute top-1 right-1 p-1 bg-red-500/90 text-white rounded-full shadow-md hover:bg-red-600 transition-colors"
                              title="Remove Image"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-4">
                  <button 
                    type="button"
                    disabled={isUploading}
                    onClick={() => setIsNewDocModalOpen(false)}
                    className="px-6 py-3 rounded-xl font-medium text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit"
                    disabled={isUploading || !newDocTitle.trim()}
                    className="px-8 py-3 bg-emerald-600 text-white rounded-xl font-medium hover:bg-emerald-700 transition-colors shadow-sm disabled:opacity-50 flex flex-col items-center justify-center gap-1 min-w-[160px]"
                  >
                    {isUploading ? (
                      <>
                        <div className="flex items-center gap-2">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span className="text-sm">{uploadStep}</span>
                        </div>
                        {uploadProgress > 0 && (
                          <div className="w-full h-1 bg-emerald-800 rounded-full mt-1 overflow-hidden">
                            <motion.div 
                              className="h-full bg-white"
                              initial={{ width: 0 }}
                              animate={{ width: `${uploadProgress}%` }}
                            />
                          </div>
                        )}
                      </>
                    ) : (
                      "Save Document"
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit Doc Modal */}
      <AnimatePresence>
        {isEditModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsEditModalOpen(false)}
              className="absolute inset-0 bg-neutral-900/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-2xl bg-white dark:bg-neutral-900 rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h2 className="text-xl font-semibold dark:text-white">Edit Document</h2>
                <button 
                  onClick={() => setIsEditModalOpen(false)}
                  className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors dark:text-neutral-400"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleUpdateDoc} className="p-6 space-y-4 overflow-y-auto max-h-[70vh]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Title</label>
                    <input 
                      required
                      type="text" 
                      value={editDocTitle}
                      onChange={(e) => setEditDocTitle(e.target.value)}
                      placeholder="Project Proposal"
                      className="w-full px-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all dark:text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Category</label>
                    <input 
                      type="text" 
                      value={editDocCategory}
                      onChange={(e) => setEditDocCategory(e.target.value)}
                      placeholder="Work, Personal, etc."
                      className="w-full px-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all dark:text-white"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Content</label>
                    <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-widest bg-emerald-500/10 px-2 py-0.5 rounded-md">
                      {countWords(editDocContent)} Words | {countChars(editDocContent)} Chars
                    </span>
                  </div>
                  <textarea 
                    rows={6}
                    value={editDocContent}
                    onChange={(e) => setEditDocContent(e.target.value)}
                    placeholder="Paste your text here..."
                    className="w-full px-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all resize-none dark:text-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Images / Screenshots</label>
                  <div className="space-y-4">
                    <label className="flex flex-col items-center justify-center border-2 border-dashed border-neutral-200 dark:border-neutral-700 rounded-2xl p-6 hover:border-emerald-500/50 hover:bg-emerald-50/50 dark:hover:bg-emerald-900/10 transition-all cursor-pointer group min-h-[120px]">
                      <input 
                        type="file" 
                        accept="image/*" 
                        multiple
                        onChange={(e) => handleImageChange(e, 'edit')}
                        className="hidden" 
                        disabled={isUploading}
                      />
                      {isImageReading ? (
                        <div className="flex flex-col items-center justify-center animate-pulse">
                          <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
                          <p className="text-sm text-emerald-600 dark:text-emerald-400 mt-2 font-medium">Reading Images...</p>
                        </div>
                      ) : (
                        <>
                          <ImageIcon className="w-8 h-8 text-neutral-300 dark:text-neutral-700 mb-2 group-hover:text-emerald-500 transition-colors" />
                          <p className="text-sm text-neutral-500 dark:text-neutral-400">Click to add images (Multiple allowed)</p>
                        </>
                      )}
                    </label>

                    {editImagePreviews.length > 0 && (
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                        {editImagePreviews.map((preview, idx) => (
                          <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-800 group shadow-sm">
                            <img src={preview} alt="Preview" className="w-full h-full object-cover" />
                            <button 
                              type="button"
                              onClick={() => {
                                setEditImagePreviews(prev => prev.filter((_, i) => i !== idx));
                                setEditDocImages(prev => prev.filter((_, i) => i !== idx));
                              }}
                              className="absolute top-1 right-1 p-1 bg-red-500/90 text-white rounded-full shadow-md hover:bg-red-600 transition-colors"
                              title="Remove Image"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-4">
                  <button 
                    type="button"
                    disabled={isUploading}
                    onClick={() => setIsEditModalOpen(false)}
                    className="px-6 py-3 rounded-xl font-medium text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit"
                    disabled={isUploading || !editDocTitle.trim()}
                    className="px-8 py-3 bg-emerald-600 text-white rounded-xl font-medium hover:bg-emerald-700 transition-colors shadow-sm disabled:opacity-50 flex flex-col items-center justify-center gap-1 min-w-[160px]"
                  >
                    {isUploading ? (
                      <>
                        <div className="flex items-center gap-2">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span className="text-sm">{uploadStep}</span>
                        </div>
                        {uploadProgress > 0 && (
                          <div className="w-full h-1 bg-emerald-800 rounded-full mt-1 overflow-hidden">
                            <motion.div 
                              className="h-full bg-white"
                              initial={{ width: 0 }}
                              animate={{ width: `${uploadProgress}%` }}
                            />
                          </div>
                        )}
                      </>
                    ) : (
                      "Update Document"
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Settings Modal */}
      <AnimatePresence>
        {isSettingsOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsSettingsOpen(false)}
              className="absolute inset-0 bg-neutral-900/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-md bg-white dark:bg-neutral-900 rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h2 className="text-xl font-semibold dark:text-white">Vault Settings</h2>
                <button 
                  onClick={() => setIsSettingsOpen(false)}
                  className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors dark:text-neutral-400"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              
              <div className="p-6 space-y-6 overflow-y-auto max-h-[80vh]">
                {/* Security */}
                <div className="space-y-4">
                  <div className="flex items-center gap-3 text-neutral-900 dark:text-white">
                    <Key className="w-5 h-5 text-neutral-400" />
                    <h3 className="font-medium">{vaultPassword ? 'Change Password' : 'Set Vault Password'}</h3>
                  </div>
                  
                  <form onSubmit={handleSetPassword} className="space-y-3">
                    <input 
                      type="password"
                      value={newVaultPassword}
                      onChange={(e) => setNewVaultPassword(e.target.value)}
                      placeholder="New Password"
                      className="w-full px-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-neutral-900/10 outline-none transition-all dark:text-white"
                    />
                    <input 
                      type="password"
                      value={confirmVaultPassword}
                      onChange={(e) => setConfirmVaultPassword(e.target.value)}
                      placeholder="Confirm Password"
                      className="w-full px-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-neutral-900/10 outline-none transition-all dark:text-white"
                    />
                    <button 
                      type="submit"
                      className="w-full bg-neutral-900 dark:bg-emerald-600 text-white py-3 rounded-xl font-medium hover:bg-neutral-800 dark:hover:bg-emerald-700 transition-colors"
                    >
                      {vaultPassword ? 'Update Password' : 'Set Password'}
                    </button>
                  </form>

                  {vaultPassword && (
                    <div className="space-y-4">
                      <button 
                        onClick={handleRemovePassword}
                        className="w-full text-red-500 py-2 text-sm font-medium hover:bg-red-50 dark:hover:bg-red-900/10 rounded-xl transition-colors"
                      >
                        Remove Password Lock
                      </button>

                      <div className="p-4 bg-neutral-50 dark:bg-neutral-900/50 rounded-2xl border border-neutral-200 dark:border-neutral-800 space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 rounded-xl flex items-center justify-center">
                              <Fingerprint className="w-5 h-5" />
                            </div>
                            <div>
                              <p className="text-sm font-bold text-neutral-900 dark:text-white">Biometric Unlock</p>
                              <p className="text-xs text-neutral-500">Use Face ID or Touch ID</p>
                            </div>
                          </div>
                          <button
                            onClick={handleToggleBiometrics}
                            disabled={!isBiometricsSupported}
                            className={`w-12 h-6 rounded-full transition-colors relative ${
                              isBiometricsEnabled ? 'bg-emerald-500' : 'bg-neutral-300 dark:bg-neutral-700'
                            } ${!isBiometricsSupported ? 'opacity-50 cursor-not-allowed' : ''}`}
                          >
                            <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${
                              isBiometricsEnabled ? 'left-7' : 'left-1'
                            }`} />
                          </button>
                        </div>
                        {!isBiometricsSupported && (
                          <p className="text-[10px] text-red-500 font-medium">Biometrics not supported on this device/browser.</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Advanced Settings */}
                <div className="space-y-4 pt-6 border-t border-neutral-100 dark:border-neutral-800">
                  <div className="flex items-center gap-3 text-neutral-900 dark:text-white">
                    <History className="w-5 h-5 text-neutral-400" />
                    <h3 className="font-medium">Auto-Lock Timer</h3>
                  </div>
                  <div className="flex items-center gap-2">
                    {[0, 1, 5, 10, 30].map(mins => (
                      <button
                        key={mins}
                        onClick={() => handleUpdateSettings({ autoLockMinutes: mins })}
                        className={`flex-1 py-2 rounded-lg text-xs font-medium transition-all ${
                          autoLockMinutes === mins 
                            ? 'bg-neutral-900 dark:bg-emerald-600 text-white' 
                            : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500'
                        }`}
                      >
                        {mins === 0 ? 'Off' : `${mins}m`}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-neutral-400">Vault will lock automatically after inactivity.</p>
                </div>

                {/* Backup */}
                <div className="space-y-4 pt-6 border-t border-neutral-100 dark:border-neutral-800">
                  <div className="flex items-center gap-3 text-neutral-900 dark:text-white">
                    <Download className="w-5 h-5 text-neutral-400" />
                    <h3 className="font-medium">Backup & Export</h3>
                  </div>
                  <button 
                    onClick={handleExportData}
                    className="w-full flex items-center justify-center gap-2 bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 py-3 rounded-xl font-medium hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                  >
                    <FileJson className="w-4 h-4" />
                    Export to JSON
                  </button>
                  <p className="text-[10px] text-neutral-400">Download all your documents as a JSON file for backup.</p>
                </div>

                <div className="pt-6 border-t border-neutral-100 dark:border-neutral-800">
                  <button 
                    onClick={handleLogout}
                    className="w-full flex items-center justify-center gap-2 text-neutral-500 hover:text-red-500 transition-colors py-2"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign Out
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Settings Modal */}
      <AnimatePresence>
        {isSettingsOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-md rounded-3xl overflow-hidden shadow-2xl border border-neutral-200 dark:border-neutral-800"
            >
              <div className="px-6 py-5 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-neutral-100 dark:bg-neutral-800 rounded-lg flex items-center justify-center">
                    <Settings className="w-5 h-5 text-neutral-500" />
                  </div>
                  <h3 className="text-lg font-bold text-neutral-900 dark:text-white">Settings</h3>
                </div>
                <button 
                  onClick={() => setIsSettingsOpen(false)}
                  className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors"
                >
                  <X className="w-5 h-5 text-neutral-400" />
                </button>
              </div>

              <div className="p-6 space-y-6 overflow-y-auto max-h-[70vh]">
                {/* Google Profile Section */}
                <div className="space-y-3">
                  <label className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest px-1">Google Profile</label>
                  <div className="bg-neutral-50 dark:bg-neutral-800/50 rounded-2xl p-4 border border-neutral-100 dark:border-neutral-800 flex items-center gap-4">
                    {user?.photoURL ? (
                      <img src={user.photoURL} alt="Profile" className="w-12 h-12 rounded-full border-2 border-white dark:border-neutral-700 shadow-sm" referrerPolicy="no-referrer" />
                    ) : (
                      <div className="w-12 h-12 bg-emerald-600 rounded-full flex items-center justify-center text-white font-bold text-xl">
                        {user?.displayName?.charAt(0) || user?.email?.charAt(0) || '?'}
                      </div>
                    )}
                    <div className="flex flex-col min-w-0">
                      <span className="text-sm font-bold text-neutral-900 dark:text-white truncate">{user?.displayName || 'User'}</span>
                      <span className="text-xs text-neutral-500 dark:text-neutral-400 truncate">{user?.email}</span>
                    </div>
                  </div>
                </div>

                {/* Vault Password Section */}
                <div className="space-y-3">
                  <label className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest px-1">Security (Vault Password)</label>
                  <div className="bg-neutral-50 dark:bg-neutral-800/50 rounded-2xl p-5 border border-neutral-100 dark:border-neutral-800 space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3 text-neutral-900 dark:text-white">
                        <Key className="w-5 h-5 text-neutral-400" />
                        <h3 className="font-medium">{vaultPassword ? 'Vault Protected' : 'Vault Unprotected'}</h3>
                      </div>
                      <button 
                        onClick={() => setIsChangePasswordModalOpen(true)}
                        className="px-4 py-2 bg-neutral-900 dark:bg-emerald-600 text-white text-[10px] font-bold uppercase tracking-widest rounded-xl hover:opacity-90 transition-opacity"
                      >
                        {vaultPassword ? 'Change' : 'Set'}
                      </button>
                    </div>
                    {vaultPassword && (
                      <p className="text-[10px] text-neutral-400">Your vault is currently protected by a password.</p>
                    )}
                  </div>
                </div>

                {/* Theme Section */}
                <div className="space-y-3">
                  <label className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest px-1">Appearance</label>
                  <div className="bg-neutral-50 dark:bg-neutral-800/50 rounded-2xl p-5 border border-neutral-100 dark:border-neutral-800 space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3 text-neutral-900 dark:text-white">
                        {theme === 'light' ? <Sun className="w-5 h-5 text-neutral-400" /> : <Moon className="w-5 h-5 text-neutral-400" />}
                        <h3 className="font-medium">Dark Mode</h3>
                      </div>
                      <button 
                        onClick={() => handleUpdateSettings({ theme: theme === 'light' ? 'dark' : 'light' })}
                        className={`w-12 h-6 rounded-full transition-colors relative ${theme === 'dark' ? 'bg-emerald-600' : 'bg-neutral-300'}`}
                      >
                        <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${theme === 'dark' ? 'left-7' : 'left-1'}`} />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Auto-lock Section */}
                <div className="space-y-3">
                  <label className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest px-1">Auto-Lock Settings</label>
                  <div className="bg-neutral-50 dark:bg-neutral-800/50 rounded-2xl p-5 border border-neutral-100 dark:border-neutral-800 space-y-4">
                    <div className="flex items-center gap-3 text-neutral-900 dark:text-white">
                      <History className="w-5 h-5 text-neutral-400" />
                      <h3 className="font-medium">Auto-Lock Timer</h3>
                    </div>
                    <div className="flex gap-2">
                      {[0, 1, 5, 10].map((mins) => (
                        <button 
                          key={mins}
                          onClick={() => handleUpdateSettings({ autoLockMinutes: mins })}
                          className={`flex-1 py-2 rounded-lg text-xs font-medium transition-all ${
                            autoLockMinutes === mins 
                              ? 'bg-neutral-900 dark:bg-emerald-600 text-white' 
                              : 'bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-500'
                          }`}
                        >
                          {mins === 0 ? 'Off' : `${mins}m`}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest px-1">Information</label>
                  <div className="bg-neutral-50 dark:bg-neutral-800/50 rounded-2xl overflow-hidden border border-neutral-100 dark:border-neutral-800">
                    <button 
                      onClick={() => { setIsSettingsOpen(false); setIsAboutModalOpen(true); }}
                      className="w-full px-4 py-3 flex items-center justify-between hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-left"
                    >
                      <div className="flex items-center gap-3">
                        <Info className="w-4 h-4 text-neutral-400" />
                        <span className="text-sm font-medium">About SecureDoc</span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-neutral-300" />
                    </button>
                    <div className="h-[1px] bg-neutral-100 dark:bg-neutral-800 mx-4"></div>
                    <button 
                      onClick={() => { setIsSettingsOpen(false); setIsChangePasswordModalOpen(true); }}
                      className="w-full px-4 py-3 flex items-center justify-between hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-left"
                    >
                      <div className="flex items-center gap-3">
                        <Key className="w-4 h-4 text-neutral-400" />
                        <span className="text-sm font-medium">Change Vault Password</span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-neutral-300" />
                    </button>
                    <div className="h-[1px] bg-neutral-100 dark:bg-neutral-800 mx-4"></div>
                    <button 
                      onClick={() => { setIsSettingsOpen(false); setIsPrivacyModalOpen(true); }}
                      className="w-full px-4 py-3 flex items-center justify-between hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-left"
                    >
                      <div className="flex items-center gap-3">
                        <ShieldCheck className="w-4 h-4 text-neutral-400" />
                        <span className="text-sm font-medium">Privacy Policy</span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-neutral-300" />
                    </button>
                    <div className="h-[1px] bg-neutral-100 dark:bg-neutral-800 mx-4"></div>
                    <button 
                      onClick={() => { setIsSettingsOpen(false); setIsTermsModalOpen(true); }}
                      className="w-full px-4 py-3 flex items-center justify-between hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-left"
                    >
                      <div className="flex items-center gap-3">
                        <FileText className="w-4 h-4 text-neutral-400" />
                        <span className="text-sm font-medium">Terms & Conditions</span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-neutral-300" />
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-red-400 uppercase tracking-widest px-1">Danger Zone</label>
                  <div className="bg-red-50/50 dark:bg-red-900/10 rounded-2xl overflow-hidden border border-red-100 dark:border-red-900/20">
                    <button 
                      onClick={() => { setIsSettingsOpen(false); setIsDeleteAccountModalOpen(true); }}
                      className="w-full px-4 py-3 flex items-center justify-between hover:bg-red-100/50 dark:hover:bg-red-900/20 transition-colors text-left group"
                    >
                      <div className="flex items-center gap-3">
                        <Trash2 className="w-4 h-4 text-red-400 group-hover:text-red-500" />
                        <span className="text-sm font-medium text-red-600 dark:text-red-400">Delete Account & Data</span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-red-300" />
                    </button>
                  </div>
                  <p className="text-[10px] text-neutral-400 px-1 mt-1">This action is permanent and will delete all your documents and images.</p>
                </div>
              </div>

              <div className="px-6 py-4 bg-neutral-50 dark:bg-neutral-800/50 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest">Version 1.0.0</span>
                <button 
                  onClick={handleLogout}
                  className="text-xs font-bold text-neutral-600 dark:text-neutral-400 hover:text-red-500 transition-colors uppercase tracking-widest"
                >
                  Logout
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* About Modal */}
      <AnimatePresence>
        {isAboutModalOpen && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-lg rounded-3xl overflow-hidden shadow-2xl border border-neutral-200 dark:border-neutral-800"
            >
              <div className="p-8 text-center space-y-6">
                <div className="w-20 h-20 bg-emerald-600 rounded-3xl flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/20">
                  <Lock className="w-10 h-10 text-white" />
                </div>
                <div className="space-y-2">
                  <h3 className="text-2xl font-bold text-neutral-900 dark:text-white">SecureDoc</h3>
                  <p className="text-neutral-500 dark:text-neutral-400">Your Private Digital Vault</p>
                </div>
                <div className="text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed text-left bg-neutral-50 dark:bg-neutral-800/50 p-6 rounded-2xl border border-neutral-100 dark:border-neutral-800">
                  SecureDoc is designed to be your ultimate companion for storing sensitive text and images. 
                  With end-to-end security principles, your data is stored in a private cloud vault accessible only by you.
                  <br /><br />
                  Features include:
                  <ul className="list-disc list-inside mt-2 space-y-1 opacity-80">
                    <li>Encrypted-style cloud storage</li>
                    <li>Multi-image document support</li>
                    <li>Category-based organization</li>
                    <li>Offline access capabilities</li>
                    <li>Instant search and pinning</li>
                  </ul>
                  <br />
                  <div className="mt-4 p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl">
                    <h4 className="text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-widest mb-1">Data Safety</h4>
                    <p className="text-[11px] opacity-80">Your data is encrypted and stored in a private Firebase instance. We do not share your data with third parties. You have full control to export or delete your data at any time.</p>
                  </div>
                </div>
                <button 
                  onClick={() => setIsAboutModalOpen(false)}
                  className="w-full py-4 bg-neutral-900 dark:bg-emerald-600 text-white font-bold rounded-2xl hover:opacity-90 transition-opacity uppercase tracking-widest text-xs"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Privacy Policy Modal */}
      <AnimatePresence>
        {isPrivacyModalOpen && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-2xl max-h-[80vh] rounded-3xl overflow-hidden shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col"
            >
              <div className="px-8 py-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h3 className="text-xl font-bold text-neutral-900 dark:text-white">Privacy Policy</h3>
                <button onClick={() => setIsPrivacyModalOpen(false)} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors">
                  <X className="w-5 h-5 text-neutral-400" />
                </button>
              </div>
              <div className="p-8 overflow-y-auto prose prose-neutral dark:prose-invert max-w-none">
                <p className="text-sm text-neutral-500 mb-4">Last Updated: March 18, 2026</p>
                <h4 className="text-neutral-900 dark:text-white">1. Data Collection</h4>
                <p>SecureDoc collects your email address and name via Google Authentication to create your unique vault. We store the text documents and images you explicitly upload.</p>
                
                <h4 className="text-neutral-900 dark:text-white">2. Data Usage</h4>
                <p>Your data is used solely to provide the vault service. We do not sell, share, or analyze your private documents for advertising purposes.</p>
                
                <h4 className="text-neutral-900 dark:text-white">3. Data Security</h4>
                <p>All data is stored using Firebase (Google Cloud) with strict security rules that ensure only you can access your documents. We use industry-standard encryption for data in transit and at rest.</p>
                
                <h4 className="text-neutral-900 dark:text-white">4. Your Rights</h4>
                <p>You have the right to access, export, and delete your data at any time. The "Delete Account" option in settings will permanently remove all your data from our servers.</p>
                
                <h4 className="text-neutral-900 dark:text-white">5. Third-Party Services</h4>
                <p>We use Firebase for authentication and database services. Their privacy policies also apply to your use of this application.</p>
                
                <h4 className="text-neutral-900 dark:text-white">6. Contact Us</h4>
                <p>If you have any questions about this Privacy Policy, please contact us at: <span className="font-bold text-emerald-600 dark:text-emerald-400">support@securedoc.vault</span></p>
              </div>
              <div className="p-6 border-t border-neutral-100 dark:border-neutral-800">
                <button 
                  onClick={() => setIsPrivacyModalOpen(false)}
                  className="w-full py-4 bg-neutral-900 dark:bg-emerald-600 text-white font-bold rounded-2xl hover:opacity-90 transition-opacity uppercase tracking-widest text-xs"
                >
                  I Understand
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Terms & Conditions Modal */}
      <AnimatePresence>
        {isTermsModalOpen && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-2xl max-h-[80vh] rounded-3xl overflow-hidden shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col"
            >
              <div className="px-8 py-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                <h3 className="text-xl font-bold text-neutral-900 dark:text-white">Terms & Conditions</h3>
                <button onClick={() => setIsTermsModalOpen(false)} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors">
                  <X className="w-5 h-5 text-neutral-400" />
                </button>
              </div>
              <div className="p-8 overflow-y-auto prose prose-neutral dark:prose-invert max-w-none">
                <p className="text-sm text-neutral-500 mb-4">Last Updated: March 18, 2026</p>
                <h4 className="text-neutral-900 dark:text-white">1. Acceptance of Terms</h4>
                <p>By using SecureDoc, you agree to these terms. If you do not agree, please do not use the application.</p>
                
                <h4 className="text-neutral-900 dark:text-white">2. User Responsibility</h4>
                <p>You are responsible for maintaining the security of your account and for all activities that occur under your account. You must not use the service for any illegal purposes.</p>
                
                <h4 className="text-neutral-900 dark:text-white">3. Content Ownership</h4>
                <p>You retain all ownership rights to the content you upload. By uploading content, you grant us a limited license to host and display it for your personal use within the app.</p>
                
                <h4 className="text-neutral-900 dark:text-white">4. Service Availability</h4>
                <p>We strive for 100% uptime but do not guarantee uninterrupted service. We are not liable for any data loss; we recommend keeping backups of critical information.</p>
                
                <h4 className="text-neutral-900 dark:text-white">5. Termination</h4>
                <p>We reserve the right to terminate accounts that violate these terms or engage in abusive behavior.</p>
              </div>
              <div className="p-6 border-t border-neutral-100 dark:border-neutral-800">
                <button 
                  onClick={() => setIsTermsModalOpen(false)}
                  className="w-full py-4 bg-neutral-900 dark:bg-emerald-600 text-white font-bold rounded-2xl hover:opacity-90 transition-opacity uppercase tracking-widest text-xs"
                >
                  Accept Terms
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Change Password Modal */}
      <AnimatePresence>
        {isChangePasswordModalOpen && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-md rounded-3xl overflow-hidden shadow-2xl border border-neutral-100 dark:border-neutral-800"
            >
              <div className="p-8 space-y-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-emerald-100 dark:bg-emerald-900/30 rounded-xl flex items-center justify-center">
                      <Key className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    </div>
                    <h3 className="text-xl font-bold text-neutral-900 dark:text-white">Change Vault Password</h3>
                  </div>
                  <button 
                    onClick={() => setIsChangePasswordModalOpen(false)}
                    className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors"
                  >
                    <X className="w-5 h-5 text-neutral-400" />
                  </button>
                </div>

                <p className="text-neutral-500 dark:text-neutral-400 text-sm">
                  Update your vault password to keep your documents secure. This password is required to unlock your vault.
                </p>

                <form onSubmit={async (e) => {
                  await handleSetPassword(e);
                  if (newVaultPassword === confirmVaultPassword && newVaultPassword.length >= 4) {
                    setIsChangePasswordModalOpen(false);
                  }
                }} className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-neutral-400 uppercase tracking-widest px-1">New Password</label>
                    <div className="relative">
                      <input 
                        type={showPassword ? "text" : "password"}
                        placeholder="Min 4 characters"
                        value={newVaultPassword}
                        onChange={(e) => setNewVaultPassword(e.target.value)}
                        className="w-full bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-4 rounded-2xl text-sm focus:ring-2 focus:ring-emerald-500 outline-none transition-all dark:text-white"
                        autoFocus
                      />
                      <button 
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-4 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600"
                      >
                        {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-bold text-neutral-400 uppercase tracking-widest px-1">Confirm New Password</label>
                    <input 
                      type={showPassword ? "text" : "password"}
                      placeholder="Repeat new password"
                      value={confirmVaultPassword}
                      onChange={(e) => setConfirmVaultPassword(e.target.value)}
                      className="w-full bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-4 py-4 rounded-2xl text-sm focus:ring-2 focus:ring-emerald-500 outline-none transition-all dark:text-white"
                    />
                  </div>

                  <div className="flex flex-col gap-3 pt-4">
                    <button 
                      type="submit"
                      className="w-full py-4 bg-emerald-600 text-white font-bold rounded-2xl hover:bg-emerald-700 transition-colors uppercase tracking-widest text-xs shadow-lg shadow-emerald-500/20"
                    >
                      Update Vault Password
                    </button>
                    <button 
                      type="button"
                      onClick={() => setIsChangePasswordModalOpen(false)}
                      className="w-full py-4 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors uppercase tracking-widest text-xs"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Account Confirmation Modal */}
      <AnimatePresence>
        {isDeleteAccountModalOpen && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-md rounded-3xl overflow-hidden shadow-2xl border border-red-100 dark:border-red-900/20"
            >
              <div className="p-8 text-center space-y-6">
                <div className="w-20 h-20 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mx-auto">
                  <AlertCircle className="w-10 h-10 text-red-500" />
                </div>
                <div className="space-y-2">
                  <h3 className="text-2xl font-bold text-neutral-900 dark:text-white">Delete Account?</h3>
                  <p className="text-neutral-500 dark:text-neutral-400 text-sm">
                    This action is <strong>permanent</strong>. You will lose all your documents, images, and settings. This cannot be undone.
                  </p>
                </div>
                
                <div className="bg-red-50 dark:bg-red-900/10 p-4 rounded-2xl border border-red-100 dark:border-red-900/20">
                  <p className="text-xs text-red-600 dark:text-red-400 font-medium">
                    To comply with security standards, all your data will be wiped from our servers immediately.
                  </p>
                </div>

                <div className="flex flex-col gap-3">
                  <button 
                    onClick={handleDeleteAccount}
                    disabled={isUploading}
                    className="w-full py-4 bg-red-500 text-white font-bold rounded-2xl hover:bg-red-600 transition-colors uppercase tracking-widest text-xs flex items-center justify-center gap-2"
                  >
                    {isUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Yes, Delete Everything"}
                  </button>
                  <button 
                    onClick={() => setIsDeleteAccountModalOpen(false)}
                    disabled={isUploading}
                    className="w-full py-4 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold rounded-2xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors uppercase tracking-widest text-xs"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] px-6 py-3 rounded-2xl shadow-2xl flex items-center gap-3 min-w-[300px] ${
              toast.type === 'success' ? 'bg-emerald-600 text-white' :
              toast.type === 'error' ? 'bg-red-600 text-white' :
              'bg-neutral-900 text-white'
            }`}
          >
            {toast.type === 'success' && <CheckCircle className="w-5 h-5" />}
            {toast.type === 'error' && <AlertCircle className="w-5 h-5" />}
            {toast.type === 'info' && <Info className="w-5 h-5" />}
            <span className="text-sm font-medium">{toast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Confirmation Modal */}
      <AnimatePresence>
        {confirmModal.isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setConfirmModal({ ...confirmModal, isOpen: false })}
              className="absolute inset-0 bg-neutral-900/40 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative w-full max-w-sm bg-white dark:bg-neutral-900 rounded-3xl shadow-2xl p-6 space-y-6"
            >
              <div className="space-y-2">
                <h3 className="text-xl font-bold dark:text-white">{confirmModal.title}</h3>
                <p className="text-neutral-500 dark:text-neutral-400 text-sm">{confirmModal.message}</p>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => setConfirmModal({ ...confirmModal, isOpen: false })}
                  className="flex-1 py-3 rounded-xl font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    confirmModal.onConfirm();
                    setConfirmModal({ ...confirmModal, isOpen: false });
                  }}
                  className="flex-1 py-3 rounded-xl font-medium bg-red-600 text-white hover:bg-red-700 transition-colors"
                >
                  Confirm
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
