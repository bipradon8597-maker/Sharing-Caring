import { useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Download,
  Eye,
  GripVertical,
  Search,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatBytes, formatRelativeTime, itemTypeLabel } from '../lib/device';
import { ItemTypeIcon } from './DeviceIcon';
import type { CloudItemRecord, CloudType, ItemType } from '../types/sharing';

interface CloudVaultViewProps {
  cloudType: CloudType;
  items: CloudItemRecord[];
  loading: boolean;
  onUploadFiles: (files: FileList, cloudType: CloudType) => void;
  onOpenCompose: (cloudType: CloudType) => void;
  onPreview: (item: CloudItemRecord) => void;
  onDownload: (item: CloudItemRecord) => void;
  onMoveCloud: (item: CloudItemRecord) => void;
  onShareCloud: (cloudType: CloudType) => void;
  onDelete: (item: CloudItemRecord) => void;
  onDragItemStart: (item: CloudItemRecord) => void;
  onDragItemEnd: () => void;
}

const FILTER_OPTIONS: Array<{ id: 'all' | ItemType; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'file', label: 'Files' },
  { id: 'photo', label: 'Photos' },
  { id: 'video', label: 'Video' },
  { id: 'audio', label: 'Audio' },
  { id: 'text', label: 'Text' },
  { id: 'location', label: 'Location' },
];

export function CloudVaultView({
  cloudType,
  items,
  loading,
  onUploadFiles,
  onOpenCompose,
  onPreview,
  onDownload,
  onMoveCloud,
  onShareCloud,
  onDelete,
  onDragItemStart,
  onDragItemEnd,
}: CloudVaultViewProps) {
  const [filter, setFilter] = useState<'all' | ItemType>('all');
  const [search, setSearch] = useState('');
  const [dropActive, setDropActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isReceiving = cloudType === 'receiving';
  const title = isReceiving ? 'Receiving Cloud' : 'Preserve Cloud';
  const otherCloudTitle = isReceiving ? 'Preserve Cloud' : 'Receiving Cloud';
  const totalBytes = useMemo(() => items.reduce((sum, i) => sum + i.sizeBytes, 0), [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== 'all' && item.itemType !== filter) return false;
      if (!q) return true;
      const metaTitle = item.meta?.title?.toLowerCase() || '';
      const fileName = item.meta?.fileName?.toLowerCase() || '';
      const sender = item.meta?.senderDeviceName?.toLowerCase() || '';
      const preview = item.meta?.textPreview?.toLowerCase() || '';
      return metaTitle.includes(q) || fileName.includes(q) || sender.includes(q) || preview.includes(q);
    });
  }, [items, filter, search]);

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDropActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDropActive(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files?.length) {
          e.preventDefault();
          setDropActive(false);
          onUploadFiles(e.dataTransfer.files, cloudType);
        }
      }}
      className={`space-y-6 rounded-xl transition-colors ${dropActive ? 'drop-highlight p-3 -m-3' : ''}`}
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {title}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 tabular-nums">
            Unlimited · Permanent · {items.length} item{items.length === 1 ? '' : 's'} · {formatBytes(totalBytes)} encrypted
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onShareCloud(cloudType)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5" />
            Share {title}
          </button>
          <button
            type="button"
            onClick={() => onOpenCompose(cloudType)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Add to {title}
          </button>
        </div>
      </div>

      {/* Inline Drop Bar */}
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        className="w-full px-5 py-4 border border-dashed border-slate-300 dark:border-slate-700 hover:border-teal-600 dark:hover:border-teal-500 rounded-xl bg-white/70 dark:bg-slate-900/60 flex items-center justify-between gap-4 text-left transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <Upload className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
          <p className="text-sm text-slate-700 dark:text-slate-300 truncate">
            {isReceiving
              ? 'Items sent to you arrive here automatically. Drop files here to add directly.'
              : 'Drop any files here to save permanently in your Preserve Cloud.'}
          </p>
        </div>
        <span className="text-xs font-medium text-teal-700 dark:text-teal-400 whitespace-nowrap shrink-0">
          Browse files
        </span>
      </button>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            onUploadFiles(e.target.files, cloudType);
            e.target.value = '';
          }
        }}
      />

      {/* Search + Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-lg overflow-x-auto">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === opt.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <div className="relative w-full md:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search encrypted items..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>
      </div>

      {/* Item list */}
      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="px-5 py-4 flex items-center justify-between gap-4 animate-pulse">
              <div className="flex items-center gap-3.5 flex-1">
                <div className="w-9 h-9 rounded-lg bg-slate-200 dark:bg-slate-800" />
                <div className="space-y-2 flex-1 max-w-xs">
                  <div className="h-3.5 bg-slate-200 dark:bg-slate-800 rounded w-3/4" />
                  <div className="h-3 bg-slate-100 dark:bg-slate-800/70 rounded w-1/2" />
                </div>
              </div>
              <div className="h-8 w-24 bg-slate-100 dark:bg-slate-800 rounded-lg" />
            </div>
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {items.length === 0 ? `${title} is empty` : 'No matching items'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 max-w-sm mx-auto">
            {items.length === 0
              ? isReceiving
                ? 'Everything shared with you—even while this app is closed—will be stored permanently here.'
                : 'Drag files, paste notes, record audio or video, capture photos, or pin locations to keep forever.'
              : 'Try clearing your search or choosing another content type.'}
          </p>
          {items.length === 0 && (
            <button
              type="button"
              onClick={() => onOpenCompose(cloudType)}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
            >
              Add First Item
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
          {filteredItems.map((item) => {
            const label = item.decryptFailed
              ? 'Encrypted with another device key'
              : item.meta?.title || 'Encrypted item';
            return (
              <div
                key={item.id}
                draggable={!item.decryptFailed}
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-sc-item-id', item.id);
                  e.dataTransfer.effectAllowed = 'copyMove';
                  onDragItemStart(item);
                }}
                onDragEnd={onDragItemEnd}
                className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors cursor-grab active:cursor-grabbing"
              >
                <button
                  type="button"
                  onClick={() => onPreview(item)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left"
                >
                  <GripVertical className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0 hidden sm:block" />
                  <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0">
                    <ItemTypeIcon type={item.itemType} className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {label}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums mt-0.5">
                      {itemTypeLabel(item.itemType)} · {formatBytes(item.sizeBytes)} · {formatRelativeTime(item.createdAtMs)}
                      {item.meta?.senderDeviceName ? ` · From ${item.meta.senderDeviceName}` : ''}
                      {item.autoDownloaded ? ' · Auto-downloaded' : ''}
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0 pl-12 sm:pl-0">
                  <button
                    type="button"
                    onClick={() => onPreview(item)}
                    title="Preview"
                    className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDownload(item)}
                    title="Download to device"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/60 rounded-lg whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </button>
                  <button
                    type="button"
                    onClick={() => onMoveCloud(item)}
                    title={`Move to ${otherCloudTitle}`}
                    className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <ArrowRightLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(item)}
                    title="Delete item"
                    className="p-2 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
