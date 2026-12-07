// Kiểm tra nhanh kết nối AI:  npm run ai:check            (kiểm tra cấu hình hiện tại)
//                             npm run ai:check -- --cv    (thêm: chạy thử CV mẫu qua đúng đường xử lý của hệ thống)
// Khi model đang cấu hình lỗi/treo, tự thử các model khác song song và chỉ ra model nào dùng được, nhanh nhất.
const config = require('../config');

const { mode, apiKey, baseUrl, model, timeoutMs } = config.ai;
const isVertex = baseUrl.includes('aiplatform');
const show = (title, v) => console.log(`${title.padEnd(12)}${v}`);
const modelUrl = (m) => (isVertex ? `${baseUrl}/publishers/google/models/${m}:generateContent` : `${baseUrl}/models/${m}:generateContent`);

async function call(url, { timeout = timeoutMs, ...options } = {}) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, signal: AbortSignal.timeout(timeout) });
    return { status: res.status, body: await res.json().catch(() => ({})), ms: Date.now() - t0 };
  } catch (err) {
    const timedOut = err.name === 'TimeoutError' || err.name === 'AbortError';
    return { status: 0, ms: Date.now() - t0, body: { error: { message: timedOut ? `Quá thời gian chờ ${timeout}ms (không có phản hồi)` : `Không kết nối được (${err.cause?.code || err.message})` } } };
  }
}

// Gọi thử một model với câu hỏi cực ngắn
const ping = (m, timeout) => call(modelUrl(m), {
  timeout, method: 'POST',
  body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Trả lời đúng một từ: OK' }] }] }),
});
const answer = (r) => (r.body.candidates?.[0]?.content?.parts || []).map((p) => p.text).join('').trim();
const errText = (r) => `HTTP ${r.status}: ${r.body.error?.message || JSON.stringify(r.body)}`;

(async () => {
  console.log('=== Kiểm tra cấu hình AI ===');
  show('AI_MODE', mode);
  show('AI_BASE_URL', baseUrl);
  show('AI_MODEL', model);
  show('AI_API_KEY', apiKey ? `${apiKey.slice(0, 4)}…(${apiKey.length} ký tự)` : '(TRỐNG)');
  show('TIMEOUT', `${timeoutMs}ms`);
  if (mode !== 'gemini') console.log(`\n⚠ AI_MODE=${mode} → hệ thống KHÔNG gọi AI thật. Đặt AI_MODE=gemini trong .env.`);
  if (!apiKey) { console.log('\n✖ Chưa có AI_API_KEY.'); process.exit(1); }

  let available = [];
  if (!isVertex) {
    console.log('\n[1] Danh sách model dùng được với key này (hỗ trợ generateContent):');
    const list = await call(`${baseUrl}/models?pageSize=200`, { timeout: 20000 });
    if (list.status !== 200) {
      console.log(`  ✖ ${errText(list)}`);
    } else {
      available = (list.body.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map((m) => m.name.replace(/^models\//, '')).filter((n) => /gemini/.test(n));
      const flash = available.filter((n) => /flash/.test(n) && !/(image|tts|live|audio|embedding|omni)/.test(n));
      console.log(`  ✔ Kết nối + key OK (${list.ms}ms). Model flash: ${flash.join(', ') || '(không có)'}`);
      if (!available.includes(model)) console.log(`  ⚠ "${model}" KHÔNG nằm trong danh sách → đổi AI_MODEL.`);
    }
  }

  console.log(`\n[2] Gọi thử model đang cấu hình "${model}":`);
  const r = await ping(model, timeoutMs);
  let okModel = null;
  if (r.status === 200) {
    okModel = model;
    console.log(`  ✔ Thành công sau ${r.ms}ms. AI trả lời: "${answer(r)}"`);
  } else {
    console.log(`  ✖ ${errText(r)}`);
    if (r.status === 401 || r.status === 403) console.log('  → Key bị từ chối/API chưa bật. Xem README mục "Lỗi thường gặp".');

    // Thử song song các model khác để tìm cái dùng được
    const preferred = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3-flash-preview', 'gemini-3.5-flash', 'gemini-flash-lite-latest'];
    const candidates = (available.length ? preferred.filter((m) => available.includes(m)) : preferred).filter((m) => m !== model);
    if (candidates.length) {
      const probeTimeout = Math.min(timeoutMs, 25000);
      console.log(`\n[2b] Thử các model khác song song (mỗi model chờ tối đa ${probeTimeout / 1000}s):`);
      const results = await Promise.all(candidates.map(async (m) => ({ m, r: await ping(m, probeTimeout) })));
      results.forEach(({ m, r: x }) => console.log(x.status === 200 ? `  ✔ ${m.padEnd(28)} ${String(x.ms).padStart(6)}ms` : `  ✖ ${m.padEnd(28)} ${errText(x).slice(0, 90)}`));
      const best = results.filter(({ r: x }) => x.status === 200).sort((a, b) => a.r.ms - b.r.ms)[0];
      if (best) {
        okModel = best.m;
        console.log(`\n  → Đặt trong backend/.env:  AI_MODEL=${best.m}`);
      }
    }
    if (!okModel) { console.log('\n✖ Không model nào trả lời được. Gửi toàn bộ kết quả này để được hỗ trợ.'); process.exit(1); }
  }

  // [3] --cv: chạy đúng đường xử lý của hệ thống với CV PDF mẫu → đo thời gian + xem dữ liệu trích xuất
  if (process.argv.includes('--cv')) {
    config.ai.model = okModel; // dùng model vừa xác nhận chạy được
    const fs = require('fs');
    const path = require('path');
    const gateway = require('../gateways/AIEngineGateway');
    console.log(`\n[3] Phân tích CV mẫu bằng "${okModel}" qua AIEngineGateway (đúng như khi nộp hồ sơ):`);
    const t1 = Date.now();
    try {
      const result = await gateway.analyzeCv({
        job: { title: 'Frontend Developer', jobDescription: 'Xây dựng giao diện web', jobRequirements: 'React, JavaScript' },
        cv: { fileExtension: 'PDF', buffer: fs.readFileSync(path.join(__dirname, '../../tests/fixtures/cv-sample.pdf')) },
      });
      console.log(`  ✔ Thành công sau ${Date.now() - t1}ms.`);
      console.log('  Dữ liệu AI trích xuất:', JSON.stringify(result));
    } catch (err) {
      console.log(`  ✖ Sau ${Date.now() - t1}ms: [${err.code || 'ERR'}] ${err.message}`);
      process.exit(1);
    }
  }
})();
