import React from 'react';
import { Smartphone, Monitor, Laptop, Tablet, HardDrive } from 'lucide-react';

export interface DeviceIconProps {
  name?: string;
  size?: number;
  className?: string;
}

export const DeviceIcon: React.FC<DeviceIconProps> = ({ name = '', size = 20, className }) => {
  const lower = name.toLowerCase();

  if (lower.includes('iphone') || lower.includes('android') || lower.includes('pixel') || lower.includes('phone')) {
    return <Smartphone size={size} className={className} />;
  }
  if (lower.includes('ipad') || lower.includes('tablet')) {
    return <Tablet size={size} className={className} />;
  }
  if (lower.includes('mac') || lower.includes('laptop') || lower.includes('book')) {
    return <Laptop size={size} className={className} />;
  }
  if (lower.includes('windows') || lower.includes('pc') || lower.includes('desktop') || lower.includes('linux')) {
    return <Monitor size={size} className={className} />;
  }

  return <HardDrive size={size} className={className} />;
};
