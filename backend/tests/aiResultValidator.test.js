// Kiểm tra bộ lọc dữ liệu AI: không được cắt cụt nội dung CV một cách âm thầm.
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateAIResult } = require('../src/utils/aiResultValidator');

const base = (experience) => ({ matchScore: 80, skills: ['React'], experience, education: [] });

test('Mô tả kinh nghiệm dài (>300 ký tự) được giữ nguyên, không bị cắt giữa chữ', () => {
  const description = 'Phát triển và bảo trì giao diện web cho các sản phẩm nội bộ bằng React.js. '.repeat(12).trim(); // ~900 ký tự
  assert.ok(description.length > 600);
  const out = validateAIResult(base([{ title: 'FRONTEND DEVELOPER', company: 'Nova', period: '05/2025 – Hiện tại', description }]));
  assert.equal(out.experience[0].description, description);
});

test('Mô tả vượt giới hạn 3000 ký tự → cắt và thêm "…" để biết chưa đầy đủ', () => {
  const out = validateAIResult(base([{ title: 'Dev', description: 'a'.repeat(5000) }]));
  const d = out.experience[0].description;
  assert.equal(d.length, 3000);
  assert.ok(d.endsWith('…'));
});

test('Trường ngắn (chức danh) vẫn có giới hạn riêng', () => {
  const out = validateAIResult(base([{ title: 'x'.repeat(500) }]));
  assert.equal(out.experience[0].title.length, 200);
});
