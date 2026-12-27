import { useState } from 'react';
import { Link2, LocateFixed, Send, Share2, Shield } from 'lucide-react';
import { DeviceIcon } from './DeviceIcon';
import type { CloudItemRecord, DeviceType, NearbyDevice } from '../types/sharing';

interface NearbyRadarProps {
  myDeviceName: string;
  myDeviceType: DeviceType;
  nearbyDevices: NearbyDevice[];
  pairedDeviceIds: Set<string>;
  relayConnected: boolean;
  coordsEnabled: boolean;
  onEnableLocationProximity: () => void;
  onTapDevice: (device: NearbyDevice) => void;
  onPairDevice: (device: NearbyDevice) => void;
  onShareCloudToDevice: (device: NearbyDevice) => void;
  onDropFilesOnDevice: (device: NearbyDevice, files: FileList) => void;
  onDropItemOnDevice: (device: NearbyDevice, item: CloudItemRecord) => void;
  draggedItem: CloudItemRecord | null;
}

export function NearbyRadar({
  myDeviceName,
  myDeviceType,
  nearbyDevices,
  pairedDeviceIds,
  relayConnected,
  coordsEnabled,
  onEnableLocationProximity,
  onTapDevice,
  onPairDevice,
  onShareCloudToDevice,
  onDropFilesOnDevice,
  onDropItemOnDevice,
  draggedItem,
}: NearbyRadarProps) {
  const [hoverDeviceId, setHoverDeviceId] = useState<string | null>(null);

  const handleDragOver = (e: React.DragEvent, deviceId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setHoverDeviceId(deviceId);
  };

  const handleDrop = (e: React.DragEvent, device: NearbyDevice) => {
    e.preventDefault();
    e.stopPropagation();
    setHoverDeviceId(null);
    if (e.dataTransfer.files?.length > 0) {
      onDropFilesOnDevice(device, e.dataTransfer.files);
      return;
    }
    if (draggedItem) {
      onDropItemOnDevice(device, draggedItem);
    }
  };

  // Position nearby devices evenly on concentric rings around the center node
  const positioned = nearbyDevices.map((device, index) => {
    const angle = (index * 360) / Math.max(nearbyDevices.length, 1) - 90;
    const rad = (angle * Math.PI) / 180;
    const radiusPct = index % 2 === 0 ? 31 : 38;
    const x = 50 + radiusPct * Math.cos(rad);
    const y = 50 + radiusPct * Math.sin(rad);
    return { device, x, y };
  });

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Nearby Devices
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {relayConnected ? 'Live discovery active' : 'Reconnecting to relay'} · Tap any open device to send, or drop files straight onto it
          </p>
        </div>
        <button
          type="button"
          onClick={onEnableLocationProximity}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <LocateFixed className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
          {coordsEnabled ? 'Distance Active' : 'Enable Distance'}
        </button>
      </div>

      {/* Radar Stage */}
      <div className="relative w-full h-[360px] sm:h-[420px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex items-center justify-center">
        {/* Subtle concentric rings */}
        <div className="absolute w-44 h-44 rounded-full border border-slate-200/80 dark:border-slate-800" />
        <div className="absolute w-72 h-72 rounded-full border border-slate-200/60 dark:border-slate-800/80" />
        <div className="absolute w-[420px] h-[420px] rounded-full border border-slate-200/40 dark:border-slate-800/50" />
        {relayConnected && (
          <div className="absolute w-72 h-72 rounded-full border border-teal-600/35 radar-ring pointer-events-none" />
        )}

        {/* Center node: This device */}
        <div className="relative z-10 flex flex-col items-center gap-2 pointer-events-none">
          <div className="w-16 h-16 rounded-2xl bg-teal-700 text-white shadow-md flex items-center justify-center">
            <DeviceIcon type={myDeviceType} className="w-7 h-7" />
          </div>
          <div className="text-center">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
              {myDeviceName}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">This device</p>
          </div>
        </div>

        {/* Open nearby devices */}
        {positioned.map(({ device, x, y }) => {
          const isPaired = pairedDeviceIds.has(device.deviceId);
          const isHover = hoverDeviceId === device.deviceId;
          return (
            <button
              key={device.deviceId}
              type="button"
              onClick={() => onTapDevice(device)}
              onDragOver={(e) => handleDragOver(e, device.deviceId)}
              onDragLeave={() => setHoverDeviceId(null)}
              onDrop={(e) => handleDrop(e, device)}
              style={{ left: `${x}%`, top: `${y}%` }}
              className={`absolute z-20 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1.5 group transition-transform duration-150 ${
                isHover ? 'scale-110' : 'hover:scale-105'
              }`}
            >
              <div
                className={`w-14 h-14 rounded-2xl flex items-center justify-center border transition-colors shadow-sm ${
                  isHover
                    ? 'bg-teal-700 border-teal-600 text-white'
                    : isPaired
                    ? 'bg-teal-50 dark:bg-teal-950 border-teal-600/60 text-teal-800 dark:text-teal-300'
                    : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 group-hover:border-teal-600'
                }`}
              >
                <DeviceIcon type={device.deviceType} className="w-6 h-6" />
              </div>
              <div className="text-center max-w-[130px]">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {device.deviceName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                  {isHover
                    ? 'Drop to send'
                    : isPaired
                    ? 'Paired · Open'
                    : device.distanceKm !== null
                    ? `${device.distanceKm} km away`
                    : 'Open nearby'}
                </p>
              </div>
            </button>
          );
        })}

        {nearbyDevices.length === 0 && (
          <div className="absolute bottom-5 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Open Sharing Caring on another device or browser tab to see it appear instantly on this radar.
            </p>
          </div>
        )}
      </div>

      {/* Actionable device list */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Open Devices ({nearbyDevices.length})
        </h2>

        {nearbyDevices.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center">
            <Shield className="w-6 h-6 text-slate-400 mx-auto mb-2.5" />
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No other devices open right now
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
              You can still save encrypted files, notes, audio, video, location, and photos directly to your Preserve Cloud or send to paired offline devices.
            </p>
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
            {nearbyDevices.map((device) => {
              const isPaired = pairedDeviceIds.has(device.deviceId);
              const isHover = hoverDeviceId === device.deviceId;
              return (
                <div
                  key={device.deviceId}
                  onDragOver={(e) => handleDragOver(e, device.deviceId)}
                  onDragLeave={() => setHoverDeviceId(null)}
                  onDrop={(e) => handleDrop(e, device)}
                  className={`px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                    isHover ? 'bg-teal-50/70 dark:bg-teal-950/40' : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onTapDevice(device)}
                    className="flex items-center gap-3.5 text-left min-w-0 flex-1"
                  >
                    <div
                      className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                        isPaired
                          ? 'bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-400'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <DeviceIcon type={device.deviceType} className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {device.deviceName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                        {device.displayName} · {isPaired ? 'Paired · Auto-download ready' : 'Nearby · App open'}
                        {device.distanceKm !== null ? ` · ${device.distanceKm} km` : ''}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    {!isPaired && (
                      <button
                        type="button"
                        onClick={() => onPairDevice(device)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg whitespace-nowrap"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        Pair
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onShareCloudToDevice(device)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg whitespace-nowrap"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      Share Cloud
                    </button>
                    <button
                      type="button"
                      onClick={() => onTapDevice(device)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
