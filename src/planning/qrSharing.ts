import QRCode from 'qrcode';
import type { Trip } from '../core/types';

export function buildTripShareSummaryText(trip: Trip): string {
  const leader = trip.leaderName || trip.teamMembers.find((m) => /leader/i.test(m.role))?.name || 'Chưa chỉ định';
  return [
    `▲ LE DUONG TREKKING – CHUYẾN ĐI: ${trip.name}`,
    `Địa điểm: ${trip.location}`,
    `Ngày: ${trip.date || 'Chưa định'} (${trip.daysCount} ngày)`,
    `Điểm tập trung: ${trip.meetingPoint || 'Chưa định'}`,
    `Leader: ${leader}`,
    `Quân số: ${trip.teamMembers.length} thành viên`,
    `Trạng thái: ${trip.status}`,
    `Liên hệ khẩn cấp: ${trip.emergencyContact || trip.rangerPhone || 'Chưa nhập'}`
  ].join('\n');
}

export function buildTripQrPayload(trip: Trip): string {
  return JSON.stringify({
    v: 3,
    trip: trip.name.slice(0, 60),
    loc: trip.location.slice(0, 60),
    date: trip.date.slice(0, 30),
    days: trip.daysCount,
    meet: trip.meetingPoint.slice(0, 60),
    members: trip.teamMembers.slice(0, 20).map((m) => ({ n: m.name, r: m.role, p: m.phone, s: m.status }))
  });
}

export async function renderQrToCanvas(canvas: HTMLCanvasElement, text: string): Promise<void> {
  await QRCode.toCanvas(canvas, text, {
    width: 240,
    margin: 2,
    color: { dark: '#064e3b', light: '#ffffff' }
  });
}
