import { useEffect, useState } from 'react';

export type DeviceLayout = 'desktop' | 'mobile';

const DESKTOP_MEDIA_QUERY = '(min-width: 1024px)';

export function useDeviceLayout(): DeviceLayout {
  const [layout, setLayout] = useState<DeviceLayout>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return 'desktop';
    return window.matchMedia(DESKTOP_MEDIA_QUERY).matches ? 'desktop' : 'mobile';
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const update = () => setLayout(mql.matches ? 'desktop' : 'mobile');
    update();
    if (mql.addEventListener) {
      mql.addEventListener('change', update);
      return () => mql.removeEventListener('change', update);
    }
    mql.addListener(update);
    return () => mql.removeListener(update);
  }, []);

  return layout;
}
