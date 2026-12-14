import type { InstalledRegionPack, MapLayerMeta } from './regionPackTypes';

export function createDefaultLayerRegistry(installedPacks: InstalledRegionPack[]): MapLayerMeta[] {
  const hasVectorPack = installedPacks.some((p) => p.manifest.files.some((f) => f.kind === 'vector'));
  const hasDemPack = installedPacks.some((p) => p.manifest.files.some((f) => f.kind === 'dem'));
  const hasContourPack = installedPacks.some((p) => p.manifest.files.some((f) => f.kind === 'contour'));
  const hasRasterPack = installedPacks.some((p) => p.manifest.files.some((f) => f.kind === 'raster'));
  const packDate = installedPacks[0]?.manifest.dataDate ?? null;

  return [
    {
      id: 'topo',
      name: '1. Topographic Map (Địa hình)',
      group: 'base',
      visible: true,
      opacity: 1,
      legend: 'Nền địa hình (Region Pack cục bộ hoặc OpenTopoMap khi trực tuyến)',
      attribution: '© OpenStreetMap contributors, SRTM | OpenTopoMap (CC-BY-SA)',
      source: hasVectorPack || hasRasterPack ? 'Region Pack Offline' : 'Online-only (OpenTopoMap)',
      offlineReady: hasVectorPack || hasRasterPack,
      onlineOnly: !(hasVectorPack || hasRasterPack),
      updatedAt: packDate
    },
    {
      id: 'street',
      name: '2. Street Map (Đường phố)',
      group: 'base',
      visible: false,
      opacity: 1,
      legend: 'Giao thông và địa danh từ OpenStreetMap',
      attribution: '© OpenStreetMap contributors',
      source: hasVectorPack ? 'Region Pack Offline' : 'Online-only (OSM)',
      offlineReady: hasVectorPack,
      onlineOnly: !hasVectorPack,
      updatedAt: packDate
    },
    {
      id: 'satellite',
      name: '3. Satellite Imagery (Vệ tinh)',
      group: 'base',
      visible: false,
      opacity: 1,
      legend: 'Ảnh vệ tinh (Online-only trừ khi có Region Pack vệ tinh hợp lệ)',
      attribution: 'Esri World Imagery',
      source: 'Online-only (Esri World Imagery)',
      offlineReady: false,
      onlineOnly: true,
      updatedAt: null
    },
    {
      id: 'sat_terrain',
      name: '4. Satellite + Terrain 3D',
      group: 'base',
      visible: false,
      opacity: 1,
      legend: 'Kết hợp ảnh vệ tinh và khối địa hình DEM',
      attribution: 'Esri / Local DEM',
      source: hasDemPack ? 'Vệ tinh Online + Local DEM' : 'Online-only',
      offlineReady: false,
      onlineOnly: true,
      updatedAt: packDate
    },
    {
      id: 'contour',
      name: '5. Contour Lines (Đường đồng mức)',
      group: 'terrain',
      visible: hasContourPack,
      opacity: 0.85,
      legend: 'Đường đồng mức độ cao (từ Region Pack)',
      attribution: 'Local Contour Pack',
      source: hasContourPack ? 'Region Pack Offline' : 'Chưa tải Region Pack Contour',
      offlineReady: hasContourPack,
      onlineOnly: false,
      updatedAt: packDate
    },
    {
      id: 'hillshade',
      name: '6. Hillshade (Đổ bóng địa hình)',
      group: 'terrain',
      visible: true,
      opacity: 0.55,
      legend: 'Tạo bóng sườn núi trực tiếp trên GPU từ DEM',
      attribution: 'GPU Hillshade from DEM',
      source: hasDemPack ? 'Local DEM PMTiles' : 'Chưa có DEM offline',
      offlineReady: hasDemPack,
      onlineOnly: !hasDemPack,
      updatedAt: packDate
    },
    {
      id: 'slope',
      name: '7. Slope Shading (Độ dốc)',
      group: 'terrain',
      visible: false,
      opacity: 0.45,
      legend: 'Độ dốc địa hình (%) đọc từ DEM trong Terrain Tools',
      attribution: 'DEM Slope Analysis',
      source: hasDemPack ? 'Local DEM PMTiles' : 'Chưa có DEM offline',
      offlineReady: hasDemPack,
      onlineOnly: false,
      updatedAt: packDate
    },
    {
      id: 'aspect',
      name: '8. Aspect (Hướng sườn dốc)',
      group: 'terrain',
      visible: false,
      opacity: 0.45,
      legend: 'Hướng phơi sườn N/E/S/W tính từ DEM',
      attribution: 'DEM Aspect Analysis',
      source: hasDemPack ? 'Local DEM PMTiles' : 'Chưa có DEM offline',
      offlineReady: hasDemPack,
      onlineOnly: false,
      updatedAt: packDate
    },
    {
      id: 'dem',
      name: '9. Elevation / DEM 3D',
      group: 'terrain',
      visible: true,
      opacity: 1,
      legend: 'Mô hình số độ cao Terrarium 3D',
      attribution: 'DEM Terrarium Pack',
      source: hasDemPack ? 'Local DEM PMTiles' : 'Chưa có DEM offline',
      offlineReady: hasDemPack,
      onlineOnly: !hasDemPack,
      updatedAt: packDate
    },
    {
      id: 'gpx_route',
      name: '10. GPX Route (Tuyến kế hoạch)',
      group: 'overlay',
      visible: true,
      opacity: 0.95,
      legend: 'Cam nét đứt – Tuyến GPX đang chọn',
      attribution: 'Dữ liệu tuyến cục bộ',
      source: 'Trail Hub DB (Offline)',
      offlineReady: true,
      onlineOnly: false,
      updatedAt: null
    },
    {
      id: 'recorded_track',
      name: '11. Recorded Track (Vệt đã ghi)',
      group: 'overlay',
      visible: true,
      opacity: 0.95,
      legend: 'Xanh dương – Hành trình GPS đã ghi',
      attribution: 'GPS Tracker DB',
      source: 'Local Track DB (Offline)',
      offlineReady: true,
      onlineOnly: false,
      updatedAt: null
    },
    {
      id: 'live_gps',
      name: '12. Live GPS (Vị trí thật)',
      group: 'overlay',
      visible: true,
      opacity: 1,
      legend: 'Chấm xanh + vòng sai số + mũi tên hướng',
      attribution: 'Device GNSS',
      source: 'GNSS Hardware (Offline)',
      offlineReady: true,
      onlineOnly: false,
      updatedAt: null
    },
    {
      id: 'waypoints',
      name: '13. Waypoints',
      group: 'overlay',
      visible: true,
      opacity: 1,
      legend: 'Điểm mốc trên tuyến GPX & điểm đánh dấu nhanh',
      attribution: 'Local DB',
      source: 'Trail Hub DB (Offline)',
      offlineReady: true,
      onlineOnly: false,
      updatedAt: null
    },
    {
      id: 'poi',
      name: '14. POI (Điểm tiện ích núi)',
      group: 'overlay',
      visible: true,
      opacity: 1,
      legend: 'Nguồn nước, bãi cắm trại, bãi xe, điểm cứu hộ',
      attribution: 'Mountain Data',
      source: 'Mountain DB (Offline)',
      offlineReady: true,
      onlineOnly: false,
      updatedAt: null
    },
    {
      id: 'danger_zones',
      name: '15. Danger Zones (Điểm nguy hiểm)',
      group: 'overlay',
      visible: true,
      opacity: 0.9,
      legend: 'Cảnh báo đỏ – Vùng/điểm nguy hiểm do người dùng đánh dấu',
      attribution: 'User Safety Markers',
      source: 'Local DB (Offline)',
      offlineReady: true,
      onlineOnly: false,
      updatedAt: null
    },
    {
      id: 'custom_layers',
      name: '16. Custom Layers (GeoJSON riêng)',
      group: 'custom',
      visible: true,
      opacity: 0.85,
      legend: 'Lớp dữ liệu GeoJSON người dùng tự nạp',
      attribution: 'User Custom Layer',
      source: 'Local DB (Offline)',
      offlineReady: true,
      onlineOnly: false,
      updatedAt: null
    }
  ];
}
