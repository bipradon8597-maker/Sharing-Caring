import {
  FileText,
  Film,
  Image as ImageIcon,
  Laptop,
  MapPin,
  Mic,
  Monitor,
  Paperclip,
  Smartphone,
  Tablet,
} from 'lucide-react';
import type { DeviceType, ItemType } from '../types/sharing';

export function DeviceIcon({
  type,
  className = 'w-5 h-5',
}: {
  type: DeviceType;
  className?: string;
}) {
  switch (type) {
    case 'phone':
      return <Smartphone className={className} />;
    case 'tablet':
      return <Tablet className={className} />;
    case 'laptop':
      return <Laptop className={className} />;
    case 'desktop':
    default:
      return <Monitor className={className} />;
  }
}

export function ItemTypeIcon({
  type,
  className = 'w-4 h-4',
}: {
  type: ItemType;
  className?: string;
}) {
  switch (type) {
    case 'text':
      return <FileText className={className} />;
    case 'photo':
      return <ImageIcon className={className} />;
    case 'audio':
      return <Mic className={className} />;
    case 'video':
      return <Film className={className} />;
    case 'location':
      return <MapPin className={className} />;
    case 'file':
    default:
      return <Paperclip className={className} />;
  }
}

export function BrandMark({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="9" fill="#0F766E" />
      <path
        d="M10.5 18.5C10.5 15.1863 13.1863 12.5 16.5 12.5C19.8137 12.5 22.5 15.1863 22.5 18.5"
        stroke="white"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M13.5 18.5C13.5 16.8431 14.8431 15.5 16.5 15.5C18.1569 15.5 19.5 16.8431 19.5 18.5"
        stroke="white"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="16.5" cy="20.5" r="2" fill="white" />
      <path
        d="M9.5 12.5L16 8L22.5 12.5"
        stroke="white"
        strokeOpacity="0.65"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
