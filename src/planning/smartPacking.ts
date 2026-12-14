import type { ChecklistItem } from '../core/types';

export interface SmartPackingInput {
  distanceKm: number;
  elevationGainM: number;
  daysCount: number;
  overnightStay: boolean;
  memberCount: number;
  weatherMaxTempC: number | null;
  rainProbPct: number | null;
}

export interface SmartPackingFormulaResult {
  recommendedWaterLitersPerPerson: number;
  recommendedMealsPerPerson: number;
  recommendedPowerBankMah: number;
  formulaExplanation: string;
  disclaimer: string;
  suggestedItems: Array<Omit<ChecklistItem, 'id'>>;
}

export function generateSmartPackingPlan(input: SmartPackingInput): SmartPackingFormulaResult {
  const distKm = Math.max(0.5, input.distanceKm || 5);
  const gainM = Math.max(0, input.elevationGainM || 0);
  const days = Math.max(1, Math.round(input.daysCount || 1));
  const members = Math.max(1, Math.round(input.memberCount || 1));
  const hotFactor = input.weatherMaxTempC !== null && input.weatherMaxTempC >= 31 ? 0.5 : 0;
  const wetWeather = input.rainProbPct !== null && input.rainProbPct >= 40;

  // Transparent water formula: base 1.2L/day + 0.3L per 5km + 0.3L per 400m climb + heat buffer
  const waterLitersPerPerson = Number(
    (1.2 * days + (distKm / 5) * 0.3 + (gainM / 400) * 0.3 + hotFactor * days).toFixed(1)
  );
  const bottles500ml = Math.max(2, Math.ceil(waterLitersPerPerson * 2));
  const mealsPerPerson = days * 2 + (input.overnightStay ? 1 : 0);
  const powerBankCount = days >= 2 ? 2 : 1;

  const items: Array<Omit<ChecklistItem, 'id'>> = [
    {
      category: 'Nước uống và thực phẩm',
      name: `Nước uống (chai 500ml, gợi ý ${waterLitersPerPerson}L/người)`,
      qty: bottles500ml,
      unitWeight: 520,
      priority: 'Bắt buộc',
      checked: false,
      packed: false,
      isWaterOrFood: true
    },
    {
      category: 'Nước uống và thực phẩm',
      name: 'Nước điện giải / Bù khoáng',
      qty: Math.max(1, Math.ceil(days * 1.5)),
      unitWeight: 510,
      priority: 'Bắt buộc',
      checked: false,
      packed: false,
      isWaterOrFood: true
    },
    {
      category: 'Nước uống và thực phẩm',
      name: `Khẩu phần ăn chính & năng lượng nhanh (${mealsPerPerson} bữa/người)`,
      qty: mealsPerPerson,
      unitWeight: 350,
      priority: 'Bắt buộc',
      checked: false,
      packed: false,
      isWaterOrFood: true
    },
    {
      category: 'Trang phục',
      name: wetWeather ? 'Áo mưa bộ chống thấm (xác suất mưa cao)' : 'Áo mưa gọn nhẹ dự phòng',
      qty: 1,
      unitWeight: wetWeather ? 320 : 140,
      priority: 'Bắt buộc',
      checked: false,
      packed: false
    },
    {
      category: 'Trang phục',
      name: 'Áo khoác gió / giữ nhiệt',
      qty: 1,
      unitWeight: input.overnightStay ? 420 : 220,
      priority: 'Bắt buộc',
      checked: false,
      packed: false
    },
    {
      category: 'Thiết bị điện tử',
      name: 'Pin sạc dự phòng (10.000mAh+) & cáp sạc',
      qty: powerBankCount,
      unitWeight: 250,
      priority: 'Bắt buộc',
      checked: false,
      packed: false
    },
    {
      category: 'Thiết bị điện tử',
      name: members > 1 ? 'Bộ đàm / Sạc & SIM dự phòng liên lạc nhóm' : 'Điện thoại đã nạp bản đồ offline & GPX',
      qty: 1,
      unitWeight: 210,
      priority: 'Bắt buộc',
      checked: false,
      packed: false
    },
    {
      category: 'Dụng cụ an toàn',
      name: 'Đèn pin đội đầu (Headlamp) + pin dự phòng',
      qty: 1,
      unitWeight: 110,
      priority: 'Bắt buộc',
      checked: false,
      packed: false
    },
    {
      category: 'Dụng cụ an toàn',
      name: 'Còi cứu hộ & Chăn giữ nhiệt khẩn cấp',
      qty: 1,
      unitWeight: 70,
      priority: 'Bắt buộc',
      checked: false,
      packed: false
    },
    {
      category: 'Y tế và sơ cứu',
      name: 'Bộ sơ cứu cá nhân (băng gạc, băng thun, sát khuẩn)',
      qty: 1,
      unitWeight: 180,
      priority: 'Bắt buộc',
      checked: false,
      packed: false
    }
  ];

  if (input.overnightStay) {
    items.push(
      {
        category: 'Vật dụng cá nhân',
        name: 'Lều / Tarp & Túi ngủ phù hợp nhiệt độ ban đêm',
        qty: 1,
        unitWeight: 1800,
        priority: 'Bắt buộc',
        checked: false,
        packed: false
      },
      {
        category: 'Vật dụng cá nhân',
        name: 'Thảm cách nhiệt (Sleeping pad)',
        qty: 1,
        unitWeight: 420,
        priority: 'Khuyến nghị',
        checked: false,
        packed: false
      }
    );
  }

  return {
    recommendedWaterLitersPerPerson: waterLitersPerPerson,
    recommendedMealsPerPerson: mealsPerPerson,
    recommendedPowerBankMah: powerBankCount * 10000,
    formulaExplanation: `Nước/người = 1.2L×${days}ngày + (${distKm.toFixed(1)}km/5)×0.3L + (${gainM}m/400)×0.3L${hotFactor > 0 ? ' + 0.5L nắng nóng' : ''} = ${waterLitersPerPerson}L (${bottles500ml} chai 500ml). Đoàn ${members} người.`,
    disclaimer: 'Gợi ý mang tính tham khảo kỹ thuật để chuẩn bị hành trang, có thể tự chỉnh sửa và KHÔNG phải tư vấn y tế.',
    suggestedItems: items
  };
}
