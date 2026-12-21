import type { DemoSession } from '@app/api';
import cutejIcon from '../assets/desktop/cutej.svg';
import zenmindIcon from '../assets/desktop/zenmind.svg';

const brands = {
  cutej: { name: 'CuteJ', scheme: 'cutej', icon: cutejIcon },
  zenmind: { name: 'ZenMind', scheme: 'zenmind', icon: zenmindIcon }
} as const;

export function getDesktopBrand(brand: DemoSession['desktopBrand']) {
  return brand && Object.hasOwn(brands, brand) ? brands[brand] : brands.cutej;
}
