const AIError = require('./AIError');

const invalid = (why) => new AIError('AI_INVALID_RESPONSE', `Dữ liệu AI không hợp lệ: ${why}`);
// Giới hạn độ dài từng trường (chống dữ liệu quá lớn). Mô tả kinh nghiệm cần dài vì CV thường liệt kê nhiều việc.
const LIMITS = { title: 200, company: 200, period: 100, description: 3000, degree: 200, school: 200, year: 50, skill: 100 };

// Nếu vượt giới hạn thì cắt và thêm "…" để người xem biết nội dung chưa đầy đủ (không cắt âm thầm giữa chữ)
function str(v, max) {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  const text = String(v).trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function toList(value, field) {
  if (!Array.isArray(value)) throw invalid(`${field} phải là mảng`);
  return value;
}

// Chỉ giữ các trường đã biết, ép về chuỗi/giới hạn độ dài; bỏ phần tử rỗng
function pickFields(item, fields) {
  if (typeof item === 'string') return item.trim() ? { [fields[0]]: str(item, LIMITS[fields[0]]) } : null;
  if (!item || typeof item !== 'object') return null;
  const out = {};
  fields.forEach((f) => { const v = str(item[f], LIMITS[f]); if (v) out[f] = v; });
  return Object.keys(out).length ? out : null;
}

// 9E1: AI trả dữ liệu sai cấu trúc → ném lỗi, KHÔNG dùng dữ liệu đó.
function validateAIResult(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid('không phải đối tượng JSON');

  const score = typeof raw.matchScore === 'string' ? Number(raw.matchScore) : raw.matchScore;
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 100)
    throw invalid('matchScore phải là số từ 0 đến 100');

  const skills = toList(raw.skills, 'skills').map((s) => str(s, LIMITS.skill)).filter(Boolean).slice(0, 50);
  const experience = toList(raw.experience, 'experience').map((e) => pickFields(e, ['title', 'company', 'period', 'description'])).filter(Boolean).slice(0, 20);
  const education = toList(raw.education, 'education').map((e) => pickFields(e, ['degree', 'school', 'year'])).filter(Boolean).slice(0, 10);

  return { matchScore: Math.round(score * 10) / 10, skills, experience, education };
}

module.exports = { validateAIResult };
