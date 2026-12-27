import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Mic,
  Paperclip,
  Send,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { inferItemTypeFromMime, formatBytes } from '../lib/device';
import type { CloudType, ItemType, SharePayloadInput } from '../types/sharing';

export type ComposeDestination =
  | { kind: 'cloud'; cloudType: CloudType }
  | {
      kind: 'device';
      deviceId: string;
      deviceName: string;
      uid: string;
      publicKeyJwk: string;
      isPaired: boolean;
    };

interface ComposePanelProps {
  destination: ComposeDestination;
  onDestinationChange?: (dest: ComposeDestination) => void;
  availableDevices?: Array<{
    deviceId: string;
    deviceName: string;
    uid: string;
    publicKeyJwk: string;
    isPaired: boolean;
  }>;
  onSubmit: (payloads: SharePayloadInput[], destination: ComposeDestination) => Promise<void>;
  onClose?: () => void;
  isModal?: boolean;
}

const ITEM_TABS: Array<{ id: ItemType; label: string; icon: typeof Paperclip }> = [
  { id: 'file', label: 'Files', icon: Paperclip },
  { id: 'text', label: 'Text', icon: FileText },
  { id: 'photo', label: 'Photo', icon: ImageIcon },
  { id: 'audio', label: 'Audio', icon: Mic },
  { id: 'video', label: 'Video', icon: Film },
  { id: 'location', label: 'Location', icon: MapPin },
];

export function ComposePanel({
  destination,
  onDestinationChange,
  availableDevices = [],
  onSubmit,
  onClose,
  isModal = false,
}: ComposePanelProps) {
  const [tab, setTab] = useState<ItemType>('file');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);

  // File / Photo queue
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Text note
  const [textTitle, setTextTitle] = useState('');
  const [textBody, setTextBody] = useState('');

  // Audio recorder
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioSeconds, setAudioSeconds] = useState(0);
  const audioRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioTimerRef = useRef<number | null>(null);

  // Video / Photo camera
  const [cameraMode, setCameraMode] = useState<'off' | 'photo' | 'video'>('off');
  const [recordingVideo, setRecordingVideo] = useState(false);
  const [capturedMediaBlob, setCapturedMediaBlob] = useState<Blob | null>(null);
  const [capturedMediaUrl, setCapturedMediaUrl] = useState<string | null>(null);
  const [capturedMediaKind, setCapturedMediaKind] = useState<'photo' | 'video'>('photo');
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const videoRecorderRef = useRef<MediaRecorder | null>(null);
  const videoChunksRef = useRef<Blob[]>([]);

  // Location
  const [locationData, setLocationData] = useState<{
    lat: number;
    lng: number;
    accuracyM: number;
  } | null>(null);
  const [locationLabel, setLocationLabel] = useState('');
  const [locating, setLocating] = useState(false);

  const stopCamera = () => {
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    if (videoPreviewRef.current) videoPreviewRef.current.srcObject = null;
    setCameraMode('off');
    setRecordingVideo(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
      if (audioTimerRef.current) clearInterval(audioTimerRef.current);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      if (capturedMediaUrl) URL.revokeObjectURL(capturedMediaUrl);
    };
  }, []);

  const handleFilesAdded = (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    setSelectedFiles((prev) => [...prev, ...list]);
    setError(null);
  };

  const startAudioRecording = async () => {
    setError(null);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioBlob(null);
    setAudioUrl(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setAudioBlob(blob);
        setAudioUrl(URL.createObjectURL(blob));
      };
      recorder.start();
      audioRecorderRef.current = recorder;
      setRecordingAudio(true);
      setAudioSeconds(0);
      audioTimerRef.current = window.setInterval(() => {
        setAudioSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError('Microphone permission denied or unavailable. You can upload an audio file instead.');
    }
  };

  const stopAudioRecording = () => {
    audioRecorderRef.current?.stop();
    setRecordingAudio(false);
    if (audioTimerRef.current) {
      clearInterval(audioTimerRef.current);
      audioTimerRef.current = null;
    }
  };

  const startCamera = async (mode: 'photo' | 'video') => {
    setError(null);
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: mode === 'video',
      });
      mediaStreamRef.current = stream;
      setCameraMode(mode);
      window.setTimeout(() => {
        if (videoPreviewRef.current) {
          videoPreviewRef.current.srcObject = stream;
          void videoPreviewRef.current.play();
        }
      }, 50);
    } catch {
      setError('Camera permission denied or unavailable. You can upload media files instead.');
    }
  };

  const capturePhoto = () => {
    const video = videoPreviewRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        if (capturedMediaUrl) URL.revokeObjectURL(capturedMediaUrl);
        setCapturedMediaKind('photo');
        setCapturedMediaBlob(blob);
        setCapturedMediaUrl(URL.createObjectURL(blob));
        stopCamera();
      },
      'image/jpeg',
      0.9
    );
  };

  const startVideoRecording = () => {
    const stream = mediaStreamRef.current;
    if (!stream) return;
    const recorder = new MediaRecorder(stream);
    videoChunksRef.current = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) videoChunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(videoChunksRef.current, { type: recorder.mimeType || 'video/webm' });
      if (capturedMediaUrl) URL.revokeObjectURL(capturedMediaUrl);
      setCapturedMediaKind('video');
      setCapturedMediaBlob(blob);
      setCapturedMediaUrl(URL.createObjectURL(blob));
      stopCamera();
    };
    recorder.start();
    videoRecorderRef.current = recorder;
    setRecordingVideo(true);
  };

  const stopVideoRecording = () => {
    videoRecorderRef.current?.stop();
    setRecordingVideo(false);
  };

  const captureLocation = () => {
    setError(null);
    if (!navigator.geolocation) {
      setError('Geolocation is not supported in this browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocationData({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracyM: Math.round(pos.coords.accuracy),
        });
        setLocating(false);
      },
      () => {
        setError('Could not access your location. Allow location permission and try again.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSend = async () => {
    setError(null);
    const payloads: SharePayloadInput[] = [];

    if (tab === 'file' || (tab === 'photo' && selectedFiles.length > 0)) {
      if (selectedFiles.length === 0 && !(tab === 'photo' && capturedMediaBlob)) {
        setError('Select or drop at least one file to send.');
        return;
      }
      for (const file of selectedFiles) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        payloads.push({
          itemType: inferItemTypeFromMime(file.type, file.name),
          title: file.name,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          bytes,
        });
      }
    }

    if (tab === 'text') {
      if (!textBody.trim()) {
        setError('Write or paste some text to share.');
        return;
      }
      const bytes = new TextEncoder().encode(textBody);
      const title = textTitle.trim() || textBody.trim().slice(0, 48);
      const safeFile = title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'note';
      payloads.push({
        itemType: 'text',
        title,
        fileName: `${safeFile}.txt`,
        mimeType: 'text/plain;charset=utf-8',
        bytes,
        textPreview: textBody.slice(0, 480),
      });
    }

    if (tab === 'audio') {
      if (audioBlob) {
        const bytes = new Uint8Array(await audioBlob.arrayBuffer());
        const ext = audioBlob.type.includes('mp4') ? 'm4a' : 'webm';
        payloads.push({
          itemType: 'audio',
          title: `Voice note (${audioSeconds}s)`,
          fileName: `voice_note_${Date.now()}.${ext}`,
          mimeType: audioBlob.type || 'audio/webm',
          bytes,
        });
      } else if (selectedFiles.length > 0) {
        for (const f of selectedFiles) {
          payloads.push({
            itemType: 'audio',
            title: f.name,
            fileName: f.name,
            mimeType: f.type || 'audio/mpeg',
            bytes: new Uint8Array(await f.arrayBuffer()),
          });
        }
      } else {
        setError('Record audio or choose an audio file first.');
        return;
      }
    }

    if (tab === 'photo' && capturedMediaBlob && capturedMediaKind === 'photo') {
      const bytes = new Uint8Array(await capturedMediaBlob.arrayBuffer());
      payloads.push({
        itemType: 'photo',
        title: `Photo ${new Date().toLocaleTimeString()}`,
        fileName: `photo_${Date.now()}.jpg`,
        mimeType: 'image/jpeg',
        bytes,
      });
    }

    if (tab === 'video') {
      if (capturedMediaBlob && capturedMediaKind === 'video') {
        const bytes = new Uint8Array(await capturedMediaBlob.arrayBuffer());
        payloads.push({
          itemType: 'video',
          title: `Video clip ${new Date().toLocaleTimeString()}`,
          fileName: `video_${Date.now()}.webm`,
          mimeType: capturedMediaBlob.type || 'video/webm',
          bytes,
        });
      } else if (selectedFiles.length > 0) {
        for (const f of selectedFiles) {
          payloads.push({
            itemType: 'video',
            title: f.name,
            fileName: f.name,
            mimeType: f.type || 'video/mp4',
            bytes: new Uint8Array(await f.arrayBuffer()),
          });
        }
      } else {
        setError('Record a video or choose a video file first.');
        return;
      }
    }

    if (tab === 'location') {
      if (!locationData) {
        setError('Capture your current location first.');
        return;
      }
      const label = locationLabel.trim() || `${locationData.lat}, ${locationData.lng}`;
      const geojson = {
        type: 'Feature',
        properties: {
          name: label,
          accuracyMeters: locationData.accuracyM,
          capturedAt: new Date().toISOString(),
        },
        geometry: {
          type: 'Point',
          coordinates: [locationData.lng, locationData.lat],
        },
      };
      const bytes = new TextEncoder().encode(JSON.stringify(geojson, null, 2));
      payloads.push({
        itemType: 'location',
        title: label,
        fileName: `location_${Date.now()}.geojson`,
        mimeType: 'application/geo+json',
        bytes,
        lat: locationData.lat,
        lng: locationData.lng,
        accuracyM: locationData.accuracyM,
        locationLabel: label,
      });
    }

    if (payloads.length === 0) {
      setError('Add something to encrypt and share.');
      return;
    }

    setBusy(true);
    try {
      await onSubmit(payloads, destination);
      setSelectedFiles([]);
      setTextTitle('');
      setTextBody('');
      setAudioBlob(null);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
      setCapturedMediaBlob(null);
      if (capturedMediaUrl) URL.revokeObjectURL(capturedMediaUrl);
      setCapturedMediaUrl(null);
      setLocationData(null);
      setLocationLabel('');
      onClose?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send item.');
    } finally {
      setBusy(false);
    }
  };

  const destLabel =
    destination.kind === 'cloud'
      ? destination.cloudType === 'preserve'
        ? 'Preserve Cloud'
        : 'Receiving Cloud'
      : destination.deviceName;

  const destinationValue =
    destination.kind === 'cloud' ? `cloud:${destination.cloudType}` : `device:${destination.deviceId}`;

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          e.stopPropagation();
          setDropActive(true);
        }
      }}
      onDragLeave={() => setDropActive(false)}
      onDrop={(e) => {
        if (e.dataTransfer.files?.length) {
          e.preventDefault();
          e.stopPropagation();
          setDropActive(false);
          setTab('file');
          handleFilesAdded(e.dataTransfer.files);
        }
      }}
      className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col ${
        isModal ? 'w-full max-w-2xl max-h-[90vh] shadow-xl' : 'w-full'
      } ${dropActive ? 'drop-highlight' : ''}`}
    >
      <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
            {destination.kind === 'device' ? `Send to ${destination.deviceName}` : `Save to ${destLabel}`}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {destination.kind === 'device'
              ? destination.isPaired
                ? 'Paired device · Auto-downloads if open, otherwise waits in Receiving Cloud'
                : 'End-to-end encrypted · Delivered to their Receiving Cloud'
              : 'Encrypted locally before saving permanently'}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Close composer"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="p-6 space-y-5 overflow-y-auto">
        {onDestinationChange && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400 shrink-0">
              Destination
            </label>
            <select
              value={destinationValue}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'cloud:preserve') {
                  onDestinationChange({ kind: 'cloud', cloudType: 'preserve' });
                } else if (v === 'cloud:receiving') {
                  onDestinationChange({ kind: 'cloud', cloudType: 'receiving' });
                } else if (v.startsWith('device:')) {
                  const id = v.slice('device:'.length);
                  const found = availableDevices.find((d) => d.deviceId === id);
                  if (found) onDestinationChange({ kind: 'device', ...found });
                }
              }}
              className="flex-1 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="cloud:preserve">Preserve Cloud (Permanent Vault)</option>
              <option value="cloud:receiving">Receiving Cloud (Inbox Vault)</option>
              {availableDevices.map((d) => (
                <option key={d.deviceId} value={`device:${d.deviceId}`}>
                  {d.deviceName} {d.isPaired ? '(Paired)' : '(Nearby)'}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Type selector tabs */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto">
          {ITEM_TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                stopCamera();
                setError(null);
                setTab(id);
                if (id === 'file' || id === 'audio' || id === 'video' || id === 'photo') {
                  setSelectedFiles([]);
                }
              }}
              className={`flex-1 min-w-fit inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* Tab content */}
        {tab === 'file' && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-10 px-6 border border-dashed border-slate-300 dark:border-slate-700 hover:border-teal-600 dark:hover:border-teal-500 rounded-xl bg-slate-50 dark:bg-slate-800/50 transition-colors flex flex-col items-center gap-2 text-center"
            >
              <Upload className="w-6 h-6 text-teal-700 dark:text-teal-400" />
              <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Drop any files here, or click to browse
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Documents, photos, videos, audio, archives · Encrypted before leaving your device
              </span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => e.target.files && handleFilesAdded(e.target.files)}
            />
            {selectedFiles.length > 0 && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {selectedFiles.map((f, idx) => (
                  <div key={`${f.name}-${idx}`} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {f.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatBytes(f.size)} · {f.type || 'Binary file'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-slate-400 hover:text-rose-600"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'text' && (
          <div className="space-y-3">
            <input
              type="text"
              value={textTitle}
              onChange={(e) => setTextTitle(e.target.value)}
              placeholder="Title (optional)"
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <textarea
              value={textBody}
              onChange={(e) => setTextBody(e.target.value)}
              placeholder="Write or paste a private note, link, or snippet..."
              rows={6}
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 resize-none"
            />
          </div>
        )}

        {tab === 'photo' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => (cameraMode === 'photo' ? stopCamera() : void startCamera('photo'))}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 rounded-lg whitespace-nowrap"
              >
                <Camera className="w-4 h-4" />
                {cameraMode === 'photo' ? 'Close Camera' : 'Take Photo'}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 rounded-lg whitespace-nowrap"
              >
                <ImageIcon className="w-4 h-4" />
                Choose Photos
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => e.target.files && handleFilesAdded(e.target.files)}
              />
            </div>

            {cameraMode === 'photo' && (
              <div className="space-y-3">
                <video
                  ref={videoPreviewRef}
                  muted
                  playsInline
                  className="w-full rounded-xl bg-slate-950 max-h-72 object-cover"
                />
                <button
                  type="button"
                  onClick={capturePhoto}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  Capture Snapshot
                </button>
              </div>
            )}

            {capturedMediaUrl && capturedMediaKind === 'photo' && (
              <div className="space-y-2">
                <img
                  src={capturedMediaUrl}
                  alt="Captured photo preview"
                  className="w-full max-h-64 object-contain rounded-xl bg-slate-100 dark:bg-slate-800"
                />
                <button
                  type="button"
                  onClick={() => {
                    setCapturedMediaBlob(null);
                    setCapturedMediaUrl(null);
                  }}
                  className="text-xs font-medium text-rose-600 hover:underline"
                >
                  Discard snapshot
                </button>
              </div>
            )}

            {selectedFiles.length > 0 && (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {selectedFiles.length} photo(s) ready to encrypt & send
              </p>
            )}
          </div>
        )}

        {tab === 'audio' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2.5">
              {!recordingAudio ? (
                <button
                  type="button"
                  onClick={startAudioRecording}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                >
                  <Mic className="w-4 h-4" />
                  Record Voice Note
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopAudioRecording}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-lg whitespace-nowrap"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop ({audioSeconds}s)
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 rounded-lg whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                Upload Audio
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => e.target.files && handleFilesAdded(e.target.files)}
              />
            </div>
            {audioUrl && (
              <div className="p-4 bg-slate-50 dark:bg-slate-800 rounded-xl space-y-2">
                <audio controls src={audioUrl} className="w-full" />
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  Recorded {audioSeconds}s · {formatBytes(audioBlob?.size || 0)}
                </p>
              </div>
            )}
            {selectedFiles.length > 0 && !audioUrl && (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Selected: {selectedFiles.map((f) => f.name).join(', ')}
              </p>
            )}
          </div>
        )}

        {tab === 'video' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2.5">
              {cameraMode !== 'video' ? (
                <button
                  type="button"
                  onClick={() => void startCamera('video')}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 rounded-lg whitespace-nowrap"
                >
                  <Film className="w-4 h-4" />
                  Record Video
                </button>
              ) : (
                <button
                  type="button"
                  onClick={recordingVideo ? stopVideoRecording : startVideoRecording}
                  className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white rounded-lg whitespace-nowrap ${
                    recordingVideo ? 'bg-rose-600 hover:bg-rose-700' : 'bg-teal-700 hover:bg-teal-800'
                  }`}
                >
                  {recordingVideo ? <Square className="w-3.5 h-3.5 fill-current" /> : <Film className="w-4 h-4" />}
                  {recordingVideo ? 'Stop Recording' : 'Start Recording'}
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 rounded-lg whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                Upload Video
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => e.target.files && handleFilesAdded(e.target.files)}
              />
            </div>

            {cameraMode === 'video' && (
              <video
                ref={videoPreviewRef}
                muted
                playsInline
                className="w-full rounded-xl bg-slate-950 max-h-72 object-cover"
              />
            )}

            {capturedMediaUrl && capturedMediaKind === 'video' && (
              <video controls src={capturedMediaUrl} className="w-full max-h-64 rounded-xl bg-slate-950" />
            )}

            {selectedFiles.length > 0 && !capturedMediaUrl && (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Selected: {selectedFiles.map((f) => f.name).join(', ')}
              </p>
            )}
          </div>
        )}

        {tab === 'location' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={captureLocation}
                disabled={locating}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg whitespace-nowrap"
              >
                {locating ? <Loader2 className="w-4 h-4 animate-spin" /> : <MapPin className="w-4 h-4" />}
                {locating ? 'Getting location...' : 'Capture Current Location'}
              </button>
            </div>
            <input
              type="text"
              value={locationLabel}
              onChange={(e) => setLocationLabel(e.target.value)}
              placeholder="Label (e.g., Home entrance, Coffee shop)"
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            {locationData && (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {locationLabel.trim() || 'Pinned Location'}
                  </p>
                  <p className="text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums mt-0.5">
                    {locationData.lat}, {locationData.lng} · ±{locationData.accuracyM}m
                  </p>
                </div>
                <a
                  href={`https://www.openstreetmap.org/?mlat=${locationData.lat}&mlon=${locationData.lng}#map=16/${locationData.lat}/${locationData.lng}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                >
                  Open map
                </a>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-lg">
            {error}
          </div>
        )}
      </div>

      <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 bg-slate-50/70 dark:bg-slate-900">
        <span className="text-xs text-slate-500 dark:text-slate-400">
          AES-256-GCM encrypted before transfer
        </span>
        <button
          type="button"
          onClick={() => void handleSend()}
          disabled={busy}
          className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          {busy ? 'Encrypting...' : destination.kind === 'device' ? 'Send Encrypted' : 'Save Encrypted'}
        </button>
      </div>
    </div>
  );
}
