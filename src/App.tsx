import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  Cloud,
  Download,
  Inbox,
  Link2,
  LogOut,
  Menu,
  Moon,
  Plus,
  Radio,
  Share2,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CloudVaultView } from './components/CloudVaultView';
import { ComposePanel, type ComposeDestination } from './components/ComposeModal';
import { BrandMark, DeviceIcon } from './components/DeviceIcon';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ItemPreviewModal } from './components/ItemPreviewModal';
import { NearbyRadar } from './components/NearbyRadar';
import { PairedDevicesView } from './components/PairedDevicesView';
import { SharedCloudsView } from './components/SharedCloudsView';
import { SecurityModal } from './components/SecurityModal';
import { WelcomeAuthView } from './components/WelcomeAuthView';
import {
  useRelaySocket,
  type IncomingCloudShareEvent,
  type IncomingLiveTransfer,
  type IncomingPairEvent,
} from './hooks/useRelaySocket';
import {
  claimPendingTransfersIntoReceivingCloud,
  createCloudShare,
  createDevicePairRecord,
  createPairingCode,
  deleteCloudItem,
  downloadAndDecryptCloudItem,
  downloadSharedCloudItem,
  ensureUserProfile,
  fetchCloudShares,
  fetchPairedDevices,
  fetchUserCloudItems,
  markCloudItemDownloaded,
  moveCloudItemBetweenClouds,
  openCloudShareItems,
  pairWithCode,
  preparePeerEncryptedEnvelope,
  queueOfflineTransferInFirestore,
  revokeCloudShare,
  revokeDevicePair,
  saveEncryptedItemToCloud,
  togglePairAutoDownload,
  updateDeviceSettingsInCloud,
  decryptPeerEnvelope,
} from './lib/cloudService';
import { getOrCreateDeviceKeys, getOrCreateVaultKey } from './lib/crypto';
import {
  detectDeviceType,
  getAutoDownloadPref,
  getDeviceName,
  getOrCreateDeviceId,
  inferItemTypeFromMime,
  setAutoDownloadPref,
  setDeviceName as persistDeviceName,
  triggerBrowserDownload,
} from './lib/device';
import { auth, googleProvider, testConnection } from './lib/firebase';
import type {
  AppSection,
  CloudItemRecord,
  CloudShareRecord,
  CloudType,
  NearbyDevice,
  PairedDeviceRecord,
  ShareCloudType,
  SharedItemRecord,
  SharePayloadInput,
} from './types/sharing';

interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'error';
}

function SharingCaringApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Local device identity & encryption keys
  const deviceId = useMemo(() => getOrCreateDeviceId(), []);
  const deviceType = useMemo(() => detectDeviceType(), []);
  const [deviceName, setDeviceNameState] = useState(() => getDeviceName(deviceType));
  const [editingDeviceName, setEditingDeviceName] = useState(false);
  const [deviceNameDraft, setDeviceNameDraft] = useState(deviceName);
  const [autoDownload, setAutoDownload] = useState(() => getAutoDownloadPref());
  const [deviceKeys, setDeviceKeys] = useState<{
    publicKeyJwk: string;
    privateKeyJwk: string;
    fingerprint: string;
  } | null>(null);
  const [vaultFingerprint, setVaultFingerprint] = useState<string>('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);

  // Theme
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('sc_theme');
    return saved === 'dark';
  });

  // Navigation & overlays
  const [section, setSection] = useState<AppSection>('nearby');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [quickComposeDest, setQuickComposeDest] = useState<ComposeDestination | null>(null);
  const [previewItem, setPreviewItem] = useState<CloudItemRecord | null>(null);
  const [defaultShareCloud, setDefaultShareCloud] = useState<ShareCloudType>('both');

  // Data state
  const [cloudItems, setCloudItems] = useState<CloudItemRecord[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [pairedRecords, setPairedRecords] = useState<PairedDeviceRecord[]>([]);
  const [outgoingShares, setOutgoingShares] = useState<CloudShareRecord[]>([]);
  const [incomingShares, setIncomingShares] = useState<CloudShareRecord[]>([]);
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [openedShare, setOpenedShare] = useState<{
    share: CloudShareRecord;
    items: SharedItemRecord[];
    wrapperKey: CryptoKey;
  } | null>(null);
  const [openingShare, setOpeningShare] = useState(false);

  // Drag-and-drop state
  const [draggedItem, setDraggedItem] = useState<CloudItemRecord | null>(null);
  const [externalDragActive, setExternalDragActive] = useState(false);
  const [sidebarDropHover, setSidebarDropHover] = useState<string | null>(null);
  const externalDragCounterRef = useRef(0);

  // Toast feedback
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const pushToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  // Apply dark mode class cleanly
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('sc_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  // Connectivity check + Auth state listener
  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const receivingItems = useMemo(
    () => cloudItems.filter((i) => i.cloudType === 'receiving'),
    [cloudItems]
  );
  const preserveItems = useMemo(
    () => cloudItems.filter((i) => i.cloudType === 'preserve'),
    [cloudItems]
  );

  const pairedDeviceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of pairedRecords) {
      if (p.status !== 'paired') continue;
      if (p.initiatorDeviceId === deviceId) ids.add(p.peerDeviceId);
      else if (p.peerDeviceId === deviceId) ids.add(p.initiatorDeviceId);
    }
    return ids;
  }, [pairedRecords, deviceId]);

  const pairedRecordsRef = useRef(pairedRecords);
  pairedRecordsRef.current = pairedRecords;
  const deviceKeysRef = useRef(deviceKeys);
  deviceKeysRef.current = deviceKeys;
  const userRef = useRef(user);
  userRef.current = user;
  const autoDownloadRef = useRef(autoDownload);
  autoDownloadRef.current = autoDownload;

  const refreshCloudAndMeta = useCallback(async (uid: string) => {
    setLoadingCloud(true);
    try {
      const [items, pairs, shares] = await Promise.all([
        fetchUserCloudItems(uid),
        fetchPairedDevices(uid),
        fetchCloudShares(uid),
      ]);
      setCloudItems(items);
      setPairedRecords(pairs);
      setOutgoingShares(shares.outgoing);
      setIncomingShares(shares.incoming);
    } catch (err) {
      console.error(err);
      pushToast('Could not sync cloud items.', 'error');
    } finally {
      setLoadingCloud(false);
    }
  }, [pushToast]);

  // Initialize device keys, profile, vault key, and claim any queued offline transfers
  useEffect(() => {
    if (!user) {
      setCloudItems([]);
      setPairedRecords([]);
      setOutgoingShares([]);
      setIncomingShares([]);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const [keys, vault] = await Promise.all([
          getOrCreateDeviceKeys(),
          getOrCreateVaultKey(user.uid),
        ]);
        if (cancelled) return;
        setDeviceKeys(keys);
        setVaultFingerprint(vault.fingerprint);

        await ensureUserProfile({
          uid: user.uid,
          displayName: user.displayName || user.email?.split('@')[0] || 'User',
          email: user.email || '',
          vaultFingerprint: vault.fingerprint,
          deviceId,
          deviceName,
          deviceType,
          publicKeyJwk: keys.publicKeyJwk,
          deviceFingerprint: keys.fingerprint,
          autoDownload,
        });

        await refreshCloudAndMeta(user.uid);

        // Claim any items that arrived while this device's app was closed
        const claimed = await claimPendingTransfersIntoReceivingCloud({
          uid: user.uid,
          deviceId,
          myPrivateKeyJwk: keys.privateKeyJwk,
          onClaimedItem: (saved) => {
            setCloudItems((prev) => [saved, ...prev.filter((i) => i.id !== saved.id)]);
          },
        });
        if (claimed > 0) {
          pushToast(
            `${claimed} item${claimed === 1 ? '' : 's'} received while offline saved to Receiving Cloud.`,
            'success'
          );
        }

        // Open deep-linked E2EE share URL (?share=...#key=...) if present
        const params = new URLSearchParams(window.location.search);
        const shareId = params.get('share');
        const hashMatch = window.location.hash.match(/key=([a-zA-Z0-9_\-]+)/);
        if (shareId) {
          setSection('shares');
          setOpeningShare(true);
          try {
            const res = await openCloudShareItems({
              shareId,
              linkKeyB64Url: hashMatch?.[1],
              myPrivateKeyJwk: keys.privateKeyJwk,
            });
            setOpenedShare(res);
          } catch (err) {
            pushToast(err instanceof Error ? err.message : 'Unable to open shared cloud.', 'error');
          } finally {
            setOpeningShare(false);
          }
        }
      } catch (err) {
        console.error('Initialization error:', err);
        pushToast('Failed to initialize encryption keys or cloud sync.', 'error');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.uid]);

  // Handle incoming live WebSocket encrypted transfer
  const handleLiveTransferComplete = useCallback(
    async (transfer: IncomingLiveTransfer) => {
      const currentUser = userRef.current;
      const keys = deviceKeysRef.current;
      if (!currentUser || !keys) return;

      try {
        const { bytes, meta } = await decryptPeerEnvelope({
          myPrivateKeyJwk: keys.privateKeyJwk,
          senderPublicKeyJwk: transfer.senderPublicKeyJwk,
          encryptedMeta: transfer.encryptedMeta,
          metaIv: transfer.metaIv,
          wrappedKey: transfer.wrappedKey,
          chunks: transfer.chunks,
        });

        const matchingPair = pairedRecordsRef.current.find(
          (p) =>
            p.status === 'paired' &&
            ((p.initiatorDeviceId === deviceId && p.peerDeviceId === transfer.senderDeviceId) ||
              (p.peerDeviceId === deviceId && p.initiatorDeviceId === transfer.senderDeviceId))
        );

        const shouldAutoDownload =
          Boolean(matchingPair?.autoDownloadEnabled) &&
          Boolean(autoDownloadRef.current) &&
          transfer.isPaired;

        if (shouldAutoDownload) {
          triggerBrowserDownload(bytes, meta.fileName, meta.mimeType);
        }

        const saved = await saveEncryptedItemToCloud({
          ownerUid: currentUser.uid,
          cloudType: 'receiving',
          payload: {
            itemType: transfer.itemType,
            title: meta.title,
            fileName: meta.fileName,
            mimeType: meta.mimeType,
            bytes,
            textPreview: meta.textPreview,
            lat: meta.lat,
            lng: meta.lng,
            accuracyM: meta.accuracyM,
            locationLabel: meta.locationLabel,
          },
          senderUid: transfer.senderUid,
          senderDeviceId: transfer.senderDeviceId,
          senderName: transfer.senderDisplayName,
          senderDeviceName: transfer.senderDeviceName,
          autoDownloaded: shouldAutoDownload,
        });

        setCloudItems((prev) => [saved, ...prev.filter((i) => i.id !== saved.id)]);

        pushToast(
          shouldAutoDownload
            ? `Auto-downloaded "${meta.title}" from ${transfer.senderDeviceName} & saved to Receiving Cloud.`
            : `Received "${meta.title}" from ${transfer.senderDeviceName} in Receiving Cloud.`,
          'success'
        );
      } catch (err) {
        console.error('Failed to decrypt incoming transfer:', err);
        pushToast(`Could not decrypt incoming item from ${transfer.senderDeviceName}.`, 'error');
      }
    },
    [deviceId, pushToast]
  );

  const handlePairEvent = useCallback(
    async (event: IncomingPairEvent) => {
      const currentUser = userRef.current;
      const keys = deviceKeysRef.current;
      if (!currentUser || !keys) return;

      if (event.type === 'pair:request') {
        try {
          const rec = await createDevicePairRecord({
            initiatorUid: event.senderUid,
            initiatorDeviceId: event.senderDeviceId,
            initiatorDeviceName: event.senderDeviceName,
            initiatorPublicKeyJwk: event.senderPublicKeyJwk,
            peerUid: currentUser.uid,
            peerDeviceId: deviceId,
            peerDeviceName: deviceName,
            peerPublicKeyJwk: keys.publicKeyJwk,
            status: 'paired',
          });
          setPairedRecords((prev) => [rec, ...prev.filter((p) => p.id !== rec.id)]);
          pushToast(`Paired with ${event.senderDeviceName}. Auto-download is active.`, 'success');
        } catch (err) {
          console.error(err);
        }
      } else if (event.type === 'pair:accept') {
        await refreshCloudAndMeta(currentUser.uid);
        pushToast(`${event.senderDeviceName} accepted your pairing request.`, 'success');
      }
    },
    [deviceId, deviceName, pushToast, refreshCloudAndMeta]
  );

  const handleCloudSharedEvent = useCallback(
    async (event: IncomingCloudShareEvent) => {
      const currentUser = userRef.current;
      if (!currentUser) return;
      const shares = await fetchCloudShares(currentUser.uid);
      setIncomingShares(shares.incoming);
      pushToast(
        `${event.senderDeviceName} shared "${event.label}" with you.`,
        'success'
      );
    },
    [pushToast]
  );

  const relay = useRelaySocket({
    enabled: Boolean(user && deviceKeys),
    uid: user?.uid ?? null,
    displayName: user?.displayName || user?.email?.split('@')[0] || 'User',
    deviceId,
    deviceName,
    deviceType,
    publicKeyJwk: deviceKeys?.publicKeyJwk ?? null,
    fingerprint: deviceKeys?.fingerprint ?? null,
    autoDownload,
    coords,
    onLiveTransferComplete: handleLiveTransferComplete,
    onPairEvent: handlePairEvent,
    onCloudShared: handleCloudSharedEvent,
  });

  // Global OS file drag detection anywhere on the viewport
  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        externalDragCounterRef.current++;
        setExternalDragActive(true);
      }
    };
    const onDragLeave = () => {
      externalDragCounterRef.current = Math.max(0, externalDragCounterRef.current - 1);
      if (externalDragCounterRef.current === 0) {
        setExternalDragActive(false);
      }
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };
    const onDrop = (e: DragEvent) => {
      externalDragCounterRef.current = 0;
      setExternalDragActive(false);
      if (e.dataTransfer?.files?.length) {
        e.preventDefault();
      }
    };
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in was cancelled or failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSaveDeviceName = async () => {
    const clean = persistDeviceName(deviceNameDraft);
    setDeviceNameState(clean);
    setEditingDeviceName(false);
    if (user && deviceKeys) {
      await updateDeviceSettingsInCloud({
        uid: user.uid,
        deviceId,
        name: clean,
        deviceType,
        publicKeyJwk: deviceKeys.publicKeyJwk,
        fingerprint: deviceKeys.fingerprint,
        autoDownload,
      });
    }
    pushToast(`Device renamed to "${clean}".`, 'info');
  };

  const handleEnableLocationProximity = () => {
    if (!navigator.geolocation) {
      pushToast('Geolocation not available in this browser.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        pushToast('Approximate distance enabled for nearby discovery.', 'success');
      },
      () => pushToast('Location permission denied.', 'error')
    );
  };

  const filesToPayloads = async (files: FileList): Promise<SharePayloadInput[]> => {
    const out: SharePayloadInput[] = [];
    for (const file of Array.from(files)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      out.push({
        itemType: inferItemTypeFromMime(file.type, file.name),
        title: file.name,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        bytes,
      });
    }
    return out;
  };

  // Universal send / save engine
  const executeSubmit = async (payloads: SharePayloadInput[], destination: ComposeDestination) => {
    if (!user || !deviceKeys) throw new Error('Please sign in first.');
    const senderName = user.displayName || user.email?.split('@')[0] || 'User';

    if (destination.kind === 'cloud') {
      for (const payload of payloads) {
        const saved = await saveEncryptedItemToCloud({
          ownerUid: user.uid,
          cloudType: destination.cloudType,
          payload,
          senderUid: user.uid,
          senderDeviceId: deviceId,
          senderName,
          senderDeviceName: deviceName,
        });
        setCloudItems((prev) => [saved, ...prev]);
      }
      pushToast(
        `Saved ${payloads.length} encrypted item${payloads.length === 1 ? '' : 's'} to ${
          destination.cloudType === 'preserve' ? 'Preserve Cloud' : 'Receiving Cloud'
        }.`,
        'success'
      );
      return;
    }

    // Send E2EE to target device (live WS auto-download if open, Firestore Receiving Cloud if closed)
    let liveCount = 0;
    let queuedCount = 0;
    for (const payload of payloads) {
      const env = await preparePeerEncryptedEnvelope({
        payload,
        myPrivateKeyJwk: deviceKeys.privateKeyJwk,
        peerPublicKeyJwk: destination.publicKeyJwk,
        senderName,
        senderDeviceName: deviceName,
      });

      const liveRes = await relay.sendLiveEncryptedTransfer({
        transferId: env.transferId,
        recipientDeviceId: destination.deviceId,
        itemType: payload.itemType,
        encryptedMeta: env.encryptedMeta,
        metaIv: env.metaIv,
        wrappedKey: env.wrappedKey,
        sizeBytes: env.sizeBytes,
        chunks: env.chunks,
        isPaired: destination.isPaired,
        autoDownload: destination.isPaired,
      });

      if (liveRes.deliveredLive) {
        liveCount++;
      } else {
        await queueOfflineTransferInFirestore({
          transferId: env.transferId,
          senderUid: user.uid,
          senderDeviceId: deviceId,
          senderDeviceName: deviceName,
          senderPublicKeyJwk: deviceKeys.publicKeyJwk,
          recipientUid: destination.uid,
          recipientDeviceId: destination.deviceId,
          itemType: payload.itemType,
          encryptedMeta: env.encryptedMeta,
          metaIv: env.metaIv,
          wrappedKey: env.wrappedKey,
          sizeBytes: env.sizeBytes,
          chunks: env.chunks,
        });
        queuedCount++;
      }
    }

    if (liveCount > 0 && queuedCount === 0) {
      pushToast(
        destination.isPaired
          ? `Sent ${liveCount} item${liveCount === 1 ? '' : 's'} live to ${destination.deviceName} (auto-download triggered).`
          : `Sent ${liveCount} item${liveCount === 1 ? '' : 's'} to ${destination.deviceName}'s Receiving Cloud.`,
        'success'
      );
    } else if (queuedCount > 0) {
      pushToast(
        `${destination.deviceName} is closed. Saved ${queuedCount} encrypted item${
          queuedCount === 1 ? '' : 's'
        } for their Receiving Cloud.`,
        'info'
      );
    }
  };

  const handleSendExistingItemToDevice = async (
    item: CloudItemRecord,
    target: {
      deviceId: string;
      deviceName: string;
      uid: string;
      publicKeyJwk: string;
      isPaired: boolean;
    }
  ) => {
    if (!user) return;
    try {
      const { bytes, meta } = await downloadAndDecryptCloudItem(item, user.uid);
      await executeSubmit(
        [
          {
            itemType: item.itemType,
            title: meta.title,
            fileName: meta.fileName,
            mimeType: meta.mimeType,
            bytes,
            textPreview: meta.textPreview,
            lat: meta.lat,
            lng: meta.lng,
            accuracyM: meta.accuracyM,
            locationLabel: meta.locationLabel,
          },
        ],
        { kind: 'device', ...target }
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to forward item.', 'error');
    }
  };

  const handleUploadFilesToCloud = async (files: FileList, cloudType: CloudType) => {
    try {
      const payloads = await filesToPayloads(files);
      await executeSubmit(payloads, { kind: 'cloud', cloudType });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    }
  };

  const handleMoveCloud = async (item: CloudItemRecord, forceTarget?: CloudType) => {
    if (!user) return;
    const nextCloud: CloudType = forceTarget ?? (item.cloudType === 'receiving' ? 'preserve' : 'receiving');
    if (nextCloud === item.cloudType) return;
    await moveCloudItemBetweenClouds(user.uid, item.id, nextCloud);
    setCloudItems((prev) =>
      prev.map((i) => (i.id === item.id ? { ...i, cloudType: nextCloud } : i))
    );
    setPreviewItem((prev) => (prev && prev.id === item.id ? { ...prev, cloudType: nextCloud } : prev));
    pushToast(
      `Moved "${item.meta?.title || 'item'}" to ${
        nextCloud === 'preserve' ? 'Preserve Cloud' : 'Receiving Cloud'
      }.`,
      'success'
    );
  };

  const handleDeleteItem = async (item: CloudItemRecord) => {
    if (!user) return;
    await deleteCloudItem(user.uid, item.id);
    setCloudItems((prev) => prev.filter((i) => i.id !== item.id));
    setPreviewItem((prev) => (prev?.id === item.id ? null : prev));
    pushToast(`Deleted "${item.meta?.title || 'item'}".`, 'info');
  };

  const handleDownloadItem = async (item: CloudItemRecord) => {
    if (!user) return;
    try {
      const { bytes, meta } = await downloadAndDecryptCloudItem(item, user.uid);
      triggerBrowserDownload(bytes, meta.fileName, meta.mimeType);
      await markCloudItemDownloaded(user.uid, item.id);
      setCloudItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, autoDownloaded: true } : i))
      );
      pushToast(`Downloaded "${meta.title}".`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not download item.', 'error');
    }
  };

  const handlePairNearby = async (device: NearbyDevice) => {
    if (!user || !deviceKeys) return;
    try {
      const pair = await createDevicePairRecord({
        initiatorUid: user.uid,
        initiatorDeviceId: deviceId,
        initiatorDeviceName: deviceName,
        initiatorPublicKeyJwk: deviceKeys.publicKeyJwk,
        peerUid: device.uid,
        peerDeviceId: device.deviceId,
        peerDeviceName: device.deviceName,
        peerPublicKeyJwk: device.publicKeyJwk,
        status: 'paired',
      });
      setPairedRecords((prev) => [pair, ...prev.filter((p) => p.id !== pair.id)]);
      relay.sendPairSignal('pair:request', device.deviceId, pair.id, true);
      pushToast(`Paired with ${device.deviceName}.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Pairing failed.', 'error');
    }
  };

  const handleGenerateCode = async () => {
    if (!user || !deviceKeys) return;
    setGeneratingCode(true);
    try {
      const code = await createPairingCode({
        uid: user.uid,
        deviceId,
        deviceName,
        deviceType,
        publicKeyJwk: deviceKeys.publicKeyJwk,
      });
      setGeneratedCode(code);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not generate pairing code.', 'error');
    } finally {
      setGeneratingCode(false);
    }
  };

  const handlePairWithCode = async (code: string) => {
    if (!user || !deviceKeys) return;
    const rec = await pairWithCode({
      code,
      myUid: user.uid,
      myDeviceId: deviceId,
      myDeviceName: deviceName,
      myPublicKeyJwk: deviceKeys.publicKeyJwk,
    });
    setPairedRecords((prev) => [rec, ...prev.filter((p) => p.id !== rec.id)]);
    relay.sendPairSignal('pair:accept', rec.peerDeviceId, rec.id, true);
    pushToast(`Paired permanently with ${rec.peerDeviceName}.`, 'success');
  };

  const handleCreateCloudShare = async (params: {
    cloudType: ShareCloudType;
    label: string;
    shareMode: 'direct' | 'link';
    recipientUid?: string;
    recipientDeviceId?: string;
    recipientPublicKeyJwk?: string;
  }) => {
    if (!user || !deviceKeys) throw new Error('Not signed in.');
    const items =
      params.cloudType === 'receiving'
        ? receivingItems
        : params.cloudType === 'preserve'
        ? preserveItems
        : cloudItems;

    const result = await createCloudShare({
      ownerUid: user.uid,
      ownerDeviceId: deviceId,
      ownerDeviceName: deviceName,
      ownerPublicKeyJwk: deviceKeys.publicKeyJwk,
      cloudType: params.cloudType,
      label: params.label,
      items,
      shareMode: params.shareMode,
      recipientUid: params.recipientUid,
      recipientPublicKeyJwk: params.recipientPublicKeyJwk,
      myPrivateKeyJwk: deviceKeys.privateKeyJwk,
    });

    setOutgoingShares((prev) => [result.share, ...prev]);
    if (params.shareMode === 'direct' && params.recipientDeviceId) {
      relay.notifyCloudShared(params.recipientDeviceId, result.share.id, params.cloudType, params.label);
    }
    pushToast(`Cloud share "${params.label}" created.`, 'success');
    return { shareUrl: result.shareUrl };
  };

  const availableComposerDevices = useMemo(() => {
    const map = new Map<
      string,
      { deviceId: string; deviceName: string; uid: string; publicKeyJwk: string; isPaired: boolean }
    >();
    for (const d of relay.nearbyDevices) {
      map.set(d.deviceId, {
        deviceId: d.deviceId,
        deviceName: d.deviceName,
        uid: d.uid,
        publicKeyJwk: d.publicKeyJwk,
        isPaired: pairedDeviceIds.has(d.deviceId),
      });
    }
    for (const p of pairedRecords) {
      const iAmInit = p.initiatorDeviceId === deviceId;
      const devId = iAmInit ? p.peerDeviceId : p.initiatorDeviceId;
      if (!map.has(devId)) {
        map.set(devId, {
          deviceId: devId,
          deviceName: iAmInit ? p.peerDeviceName : p.initiatorDeviceName,
          uid: iAmInit ? p.peerUid : p.initiatorUid,
          publicKeyJwk: iAmInit ? p.peerPublicKeyJwk : p.initiatorPublicKeyJwk,
          isPaired: true,
        });
      }
    }
    return Array.from(map.values());
  }, [relay.nearbyDevices, pairedRecords, pairedDeviceIds, deviceId]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <div className="flex items-center gap-3 text-slate-600 dark:text-slate-400 text-sm">
          <BrandMark className="w-7 h-7" />
          <span>Loading Sharing Caring...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <WelcomeAuthView
        onSignIn={() => void handleSignIn()}
        signingIn={signingIn}
        error={authError}
      />
    );
  }

  const navItems: Array<{
    id: AppSection;
    label: string;
    icon: typeof Radio;
    count?: number;
    dropTarget?: CloudType;
  }> = [
    { id: 'nearby', label: 'Nearby', icon: Radio, count: relay.nearbyDevices.length },
    { id: 'receiving', label: 'Receiving Cloud', icon: Inbox, count: receivingItems.length, dropTarget: 'receiving' },
    { id: 'preserve', label: 'Preserve Cloud', icon: Cloud, count: preserveItems.length, dropTarget: 'preserve' },
    { id: 'paired', label: 'Paired Devices', icon: Link2, count: pairedRecords.length },
    { id: 'shares', label: 'Shared Clouds', icon: Share2, count: incomingShares.length + outgoingShares.length },
    { id: 'compose', label: 'Send & Capture', icon: Plus },
  ];

  const sectionTitle = navItems.find((n) => n.id === section)?.label || 'Sharing Caring';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Global OS File Drop Overlay */}
      {externalDragActive && (
        <div className="fixed inset-0 z-[70] bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-6">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border-2 border-dashed border-teal-600 rounded-2xl p-8 space-y-6 text-center shadow-2xl">
            <div className="mx-auto w-12 h-12 rounded-xl bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-400 flex items-center justify-center">
              <Upload className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Drop anywhere to encrypt & save
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Choose a cloud or open device below
              </p>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  externalDragCounterRef.current = 0;
                  setExternalDragActive(false);
                  if (e.dataTransfer.files?.length) {
                    void handleUploadFilesToCloud(e.dataTransfer.files, 'receiving');
                  }
                }}
                className="p-5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-teal-600 hover:bg-teal-50/70 dark:hover:bg-teal-950/50 transition-colors"
              >
                <Inbox className="w-5 h-5 text-teal-700 dark:text-teal-400 mx-auto mb-1.5" />
                <p className="text-sm font-semibold">Receiving Cloud</p>
                <p className="text-xs text-slate-500 mt-0.5">Unlimited · Permanent</p>
              </div>
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  externalDragCounterRef.current = 0;
                  setExternalDragActive(false);
                  if (e.dataTransfer.files?.length) {
                    void handleUploadFilesToCloud(e.dataTransfer.files, 'preserve');
                  }
                }}
                className="p-5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-teal-600 hover:bg-teal-50/70 dark:hover:bg-teal-950/50 transition-colors"
              >
                <Cloud className="w-5 h-5 text-teal-700 dark:text-teal-400 mx-auto mb-1.5" />
                <p className="text-sm font-semibold">Preserve Cloud</p>
                <p className="text-xs text-slate-500 mt-0.5">Unlimited · Permanent</p>
              </div>
            </div>
            {relay.nearbyDevices.length > 0 && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500 mb-3">Or drop directly onto an open device:</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {relay.nearbyDevices.map((d) => (
                    <div
                      key={d.deviceId}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        externalDragCounterRef.current = 0;
                        setExternalDragActive(false);
                        if (e.dataTransfer.files?.length) {
                          void filesToPayloads(e.dataTransfer.files).then((payloads) =>
                            executeSubmit(payloads, {
                              kind: 'device',
                              deviceId: d.deviceId,
                              deviceName: d.deviceName,
                              uid: d.uid,
                              publicKeyJwk: d.publicKeyJwk,
                              isPaired: pairedDeviceIds.has(d.deviceId),
                            })
                          );
                        }
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-dashed border-teal-600/60 bg-teal-50/50 dark:bg-teal-950/40 text-xs font-semibold text-teal-900 dark:text-teal-200"
                    >
                      <DeviceIcon type={d.deviceType} className="w-4 h-4" />
                      {d.deviceName}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/40 lg:hidden"
        />
      )}

      {/* Sidebar Navigation (Also Live Drop Targets!) */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-[256px] shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-5 py-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandMark className="w-7 h-7 shrink-0" />
            <span className="text-base font-bold tracking-tight whitespace-nowrap truncate">
              Sharing Caring
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="p-1.5 rounded-lg lg:hidden text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            const isHoverDrop = sidebarDropHover === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setMobileMenuOpen(false);
                }}
                onDragOver={
                  item.dropTarget
                    ? (e) => {
                        e.preventDefault();
                        setSidebarDropHover(item.id);
                      }
                    : undefined
                }
                onDragLeave={item.dropTarget ? () => setSidebarDropHover(null) : undefined}
                onDrop={
                  item.dropTarget
                    ? (e) => {
                        e.preventDefault();
                        setSidebarDropHover(null);
                        if (e.dataTransfer.files?.length) {
                          void handleUploadFilesToCloud(e.dataTransfer.files, item.dropTarget!);
                        } else if (draggedItem) {
                          void handleMoveCloud(draggedItem, item.dropTarget!);
                          setDraggedItem(null);
                        }
                      }
                    : undefined
                }
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  isHoverDrop
                    ? 'drop-highlight text-teal-800 dark:text-teal-300'
                    : active
                    ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}

          {/* Drag-to-delete drop target when dragging an internal item */}
          {draggedItem && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setSidebarDropHover('trash');
              }}
              onDragLeave={() => setSidebarDropHover(null)}
              onDrop={(e) => {
                e.preventDefault();
                setSidebarDropHover(null);
                void handleDeleteItem(draggedItem);
                setDraggedItem(null);
              }}
              className={`mt-4 px-3 py-3 rounded-lg border border-dashed flex items-center justify-center gap-2 text-xs font-medium transition-colors ${
                sidebarDropHover === 'trash'
                  ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-500'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              Drop to delete
            </div>
          )}
        </nav>

        {/* Bottom device & account card */}
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          {editingDeviceName ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSaveDeviceName();
              }}
              className="flex gap-1.5"
            >
              <input
                type="text"
                value={deviceNameDraft}
                onChange={(e) => setDeviceNameDraft(e.target.value)}
                autoFocus
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-md"
              >
                Save
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDeviceNameDraft(deviceName);
                setEditingDeviceName(true);
              }}
              className="w-full flex items-center gap-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 p-1.5 -mx-1.5 rounded-lg transition-colors"
            >
              <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0">
                <DeviceIcon type={deviceType} className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {deviceName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {user.displayName || user.email}
                </p>
              </div>
            </button>
          )}

          <label className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
            <span className="inline-flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5" />
              Auto-download
            </span>
            <input
              type="checkbox"
              checked={autoDownload}
              onChange={(e) => {
                setAutoDownload(e.target.checked);
                setAutoDownloadPref(e.target.checked);
              }}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
          </label>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => setSecurityModalOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-teal-700 dark:hover:text-teal-400"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Keys
            </button>
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-rose-600"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* Main content area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-8 bg-slate-50/90 dark:bg-slate-950/90 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="p-2 rounded-lg lg:hidden text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
              Sharing Caring / <span className="text-slate-900 dark:text-slate-100">{sectionTitle}</span>
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setQuickComposeDest({ kind: 'cloud', cloudType: 'preserve' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Send or Save
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-8 py-8">
          {section === 'nearby' && (
            <NearbyRadar
              myDeviceName={deviceName}
              myDeviceType={deviceType}
              nearbyDevices={relay.nearbyDevices}
              pairedDeviceIds={pairedDeviceIds}
              relayConnected={relay.connected}
              coordsEnabled={Boolean(coords)}
              onEnableLocationProximity={handleEnableLocationProximity}
              onTapDevice={(device) =>
                setQuickComposeDest({
                  kind: 'device',
                  deviceId: device.deviceId,
                  deviceName: device.deviceName,
                  uid: device.uid,
                  publicKeyJwk: device.publicKeyJwk,
                  isPaired: pairedDeviceIds.has(device.deviceId),
                })
              }
              onPairDevice={(device) => void handlePairNearby(device)}
              onShareCloudToDevice={() => {
                setDefaultShareCloud('both');
                setSection('shares');
              }}
              onDropFilesOnDevice={(device, files) => {
                void filesToPayloads(files).then((payloads) =>
                  executeSubmit(payloads, {
                    kind: 'device',
                    deviceId: device.deviceId,
                    deviceName: device.deviceName,
                    uid: device.uid,
                    publicKeyJwk: device.publicKeyJwk,
                    isPaired: pairedDeviceIds.has(device.deviceId),
                  })
                );
              }}
              onDropItemOnDevice={(device, item) => {
                void handleSendExistingItemToDevice(item, {
                  deviceId: device.deviceId,
                  deviceName: device.deviceName,
                  uid: device.uid,
                  publicKeyJwk: device.publicKeyJwk,
                  isPaired: pairedDeviceIds.has(device.deviceId),
                });
              }}
              draggedItem={draggedItem}
            />
          )}

          {section === 'receiving' && (
            <CloudVaultView
              cloudType="receiving"
              items={receivingItems}
              loading={loadingCloud}
              onUploadFiles={(files, ct) => void handleUploadFilesToCloud(files, ct)}
              onOpenCompose={(ct) => setQuickComposeDest({ kind: 'cloud', cloudType: ct })}
              onPreview={setPreviewItem}
              onDownload={(item) => void handleDownloadItem(item)}
              onMoveCloud={(item) => void handleMoveCloud(item)}
              onShareCloud={(ct) => {
                setDefaultShareCloud(ct);
                setSection('shares');
              }}
              onDelete={(item) => void handleDeleteItem(item)}
              onDragItemStart={setDraggedItem}
              onDragItemEnd={() => setDraggedItem(null)}
            />
          )}

          {section === 'preserve' && (
            <CloudVaultView
              cloudType="preserve"
              items={preserveItems}
              loading={loadingCloud}
              onUploadFiles={(files, ct) => void handleUploadFilesToCloud(files, ct)}
              onOpenCompose={(ct) => setQuickComposeDest({ kind: 'cloud', cloudType: ct })}
              onPreview={setPreviewItem}
              onDownload={(item) => void handleDownloadItem(item)}
              onMoveCloud={(item) => void handleMoveCloud(item)}
              onShareCloud={(ct) => {
                setDefaultShareCloud(ct);
                setSection('shares');
              }}
              onDelete={(item) => void handleDeleteItem(item)}
              onDragItemStart={setDraggedItem}
              onDragItemEnd={() => setDraggedItem(null)}
            />
          )}

          {section === 'paired' && (
            <PairedDevicesView
              myDeviceId={deviceId}
              pairedRecords={pairedRecords}
              nearbyDevices={relay.nearbyDevices}
              generatedCode={generatedCode}
              generatingCode={generatingCode}
              onGenerateCode={() => void handleGenerateCode()}
              onPairWithCode={handlePairWithCode}
              onToggleAutoDownload={(pairId, enabled) => {
                void togglePairAutoDownload(pairId, enabled).then(() => {
                  setPairedRecords((prev) =>
                    prev.map((p) => (p.id === pairId ? { ...p, autoDownloadEnabled: enabled } : p))
                  );
                });
              }}
              onUnpair={(pairId) => {
                void revokeDevicePair(pairId).then(() => {
                  setPairedRecords((prev) => prev.filter((p) => p.id !== pairId));
                  pushToast('Device unpaired.', 'info');
                });
              }}
              onSendToPaired={(target) => setQuickComposeDest({ kind: 'device', ...target })}
              onDropFilesOnPaired={(target, files) => {
                void filesToPayloads(files).then((payloads) =>
                  executeSubmit(payloads, { kind: 'device', ...target })
                );
              }}
              onDropItemOnPaired={(target, item) => void handleSendExistingItemToDevice(item, target)}
              draggedItem={draggedItem}
            />
          )}

          {section === 'shares' && (
            <SharedCloudsView
              myDeviceId={deviceId}
              receivingCount={receivingItems.length}
              preserveCount={preserveItems.length}
              outgoingShares={outgoingShares}
              incomingShares={incomingShares}
              nearbyDevices={relay.nearbyDevices}
              pairedRecords={pairedRecords}
              defaultCloudSelection={defaultShareCloud}
              onCreateShare={handleCreateCloudShare}
              onRevokeShare={async (shareId) => {
                await revokeCloudShare(shareId);
                setOutgoingShares((prev) =>
                  prev.map((s) => (s.id === shareId ? { ...s, status: 'revoked' } : s))
                );
                pushToast('Cloud share revoked.', 'info');
              }}
              openedShare={openedShare}
              openingShare={openingShare}
              onOpenShare={async (shareId, linkKey) => {
                if (!deviceKeys) return;
                setOpeningShare(true);
                try {
                  const res = await openCloudShareItems({
                    shareId,
                    linkKeyB64Url: linkKey,
                    myPrivateKeyJwk: deviceKeys.privateKeyJwk,
                  });
                  setOpenedShare(res);
                } catch (err) {
                  pushToast(err instanceof Error ? err.message : 'Unable to open share.', 'error');
                } finally {
                  setOpeningShare(false);
                }
              }}
              onCloseOpenedShare={() => setOpenedShare(null)}
              onDownloadSharedItem={async (item, wrapperKey) => {
                try {
                  const { bytes, meta } = await downloadSharedCloudItem(item, wrapperKey);
                  triggerBrowserDownload(bytes, meta.fileName, meta.mimeType);
                  pushToast(`Downloaded "${meta.title}".`, 'success');
                } catch (err) {
                  pushToast(err instanceof Error ? err.message : 'Download failed.', 'error');
                }
              }}
              onSaveSharedItemToPreserve={async (item, wrapperKey) => {
                try {
                  const { bytes, meta } = await downloadSharedCloudItem(item, wrapperKey);
                  const saved = await saveEncryptedItemToCloud({
                    ownerUid: user.uid,
                    cloudType: 'preserve',
                    payload: {
                      itemType: item.itemType,
                      title: meta.title,
                      fileName: meta.fileName,
                      mimeType: meta.mimeType,
                      bytes,
                      textPreview: meta.textPreview,
                      lat: meta.lat,
                      lng: meta.lng,
                      accuracyM: meta.accuracyM,
                      locationLabel: meta.locationLabel,
                    },
                    senderUid: item.ownerUid,
                    senderDeviceId: 'shared_cloud',
                    senderName: meta.senderName || 'Shared Cloud',
                    senderDeviceName: meta.senderDeviceName || 'Shared Cloud',
                  });
                  setCloudItems((prev) => [saved, ...prev]);
                  pushToast(`Saved "${meta.title}" to your Preserve Cloud.`, 'success');
                } catch (err) {
                  pushToast(err instanceof Error ? err.message : 'Could not save copy.', 'error');
                }
              }}
            />
          )}

          {section === 'compose' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  Send & Capture
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  Encrypt files, text, photos, audio, video, or location and send to any device or permanent cloud.
                </p>
              </div>
              <ComposePanel
                destination={{ kind: 'cloud', cloudType: 'preserve' }}
                onDestinationChange={(dest) => setQuickComposeDest(dest)}
                availableDevices={availableComposerDevices}
                onSubmit={executeSubmit}
              />
            </div>
          )}
        </main>
      </div>

      {/* Quick Compose Modal */}
      {quickComposeDest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-4">
          <ComposePanel
            isModal
            destination={quickComposeDest}
            onDestinationChange={setQuickComposeDest}
            availableDevices={availableComposerDevices}
            onSubmit={executeSubmit}
            onClose={() => setQuickComposeDest(null)}
          />
        </div>
      )}

      {/* Item Decrypt & Preview Modal */}
      <ItemPreviewModal
        item={previewItem}
        onClose={() => setPreviewItem(null)}
        onDecryptBytes={(item) => downloadAndDecryptCloudItem(item, user.uid)}
        onMoveCloud={(item) => handleMoveCloud(item)}
        onDelete={handleDeleteItem}
        onDownloaded={(item) => {
          void markCloudItemDownloaded(user.uid, item.id);
          setCloudItems((prev) =>
            prev.map((i) => (i.id === item.id ? { ...i, autoDownloaded: true } : i))
          );
        }}
      />

      {/* Security & Vault Key Backup Modal */}
      <SecurityModal
        open={securityModalOpen}
        onClose={() => setSecurityModalOpen(false)}
        uid={user.uid}
        deviceFingerprint={deviceKeys?.fingerprint || ''}
        vaultFingerprint={vaultFingerprint}
        onVaultImported={(fp) => {
          setVaultFingerprint(fp);
          void refreshCloudAndMeta(user.uid);
        }}
      />

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-5 right-5 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100%-2.5rem)] pointer-events-none">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`pointer-events-auto px-4 py-3 rounded-xl border shadow-lg text-xs font-medium ${
                toast.tone === 'success'
                  ? 'bg-white dark:bg-slate-900 border-teal-600/40 text-slate-900 dark:text-slate-100'
                  : toast.tone === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
              }`}
            >
              {toast.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SharingCaringApp />
    </ErrorBoundary>
  );
}
