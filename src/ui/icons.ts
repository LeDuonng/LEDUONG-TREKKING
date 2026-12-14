import {
  Compass,
  Database,
  Download,
  FileUp,
  FolderKanban,
  ListChecks,
  MapPin,
  Mountain,
  Plus,
  Route,
  Settings,
  Trash2,
  TriangleAlert,
  Upload,
  Users,
  Wifi,
  WifiOff,
  CheckCircle2,
  RotateCcw,
  Sun,
  Moon,
  Contrast,
  Smartphone,
  Layers,
  Maximize2,
  Minimize2,
  Play,
  Pause,
  Square,
  Crosshair,
  Ruler,
  Box,
  Package,
  Map as MapIcon,
  ShieldAlert,
  Activity,
  Wrench,
  BookOpen
} from 'lucide';

type IconNode = typeof Mountain;

const ICONS = {
  compass: Compass,
  database: Database,
  download: Download,
  fileUp: FileUp,
  trips: FolderKanban,
  checklist: ListChecks,
  pin: MapPin,
  mountain: Mountain,
  plus: Plus,
  route: Route,
  settings: Settings,
  trash: Trash2,
  alert: TriangleAlert,
  upload: Upload,
  users: Users,
  wifi: Wifi,
  wifiOff: WifiOff,
  check: CheckCircle2,
  rollback: RotateCcw,
  sun: Sun,
  moon: Moon,
  contrast: Contrast,
  phone: Smartphone,
  layers: Layers,
  maximize: Maximize2,
  minimize: Minimize2,
  play: Play,
  pause: Pause,
  stop: Square,
  crosshair: Crosshair,
  ruler: Ruler,
  cube: Box,
  pack: Package,
  map: MapIcon,
  shield: ShieldAlert,
  activity: Activity,
  wrench: Wrench,
  journal: BookOpen
} as const;

export type IconName = keyof typeof ICONS;

export function createIconSvg(name: IconName, className = 'w-4 h-4'): SVGSVGElement {
  const iconData: IconNode = ICONS[name];
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);

  for (const [tag, attrs] of iconData) {
    const child = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) {
      child.setAttribute(k, String(v));
    }
    svg.appendChild(child);
  }
  return svg;
}
