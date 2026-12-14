const fs = require('fs');

let rawCode = fs.readFileSync('src/app.js', 'utf8');

// 주석 및 문자열 리터럴 안전 제거 (단순화: 템플릿 리터럴, 주석, 문자열)
function stripCommentsAndStrings(src) {
  let out = '';
  let i = 0;
  const len = src.length;
  while (i < len) {
    if (src[i] === '/' && src[i + 1] === '/') {
      // 라인 주석
      i += 2;
      while (i < len && src[i] !== '\n') i++;
      out += '\n';
    } else if (src[i] === '/' && src[i + 1] === '*') {
      // 블록 주석
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
    } else if (src[i] === '"' || src[i] === "'") {
      const quote = src[i];
      out += '""';
      i++;
      while (i < len && src[i] !== quote) {
        if (src[i] === '\\') i += 2;
        else {
          if (src[i] === '\n') out += '\n';
          i++;
        }
      }
      i++;
    } else if (src[i] === '`') {
      out += '""';
      i++;
      while (i < len && src[i] !== '`') {
        if (src[i] === '\\') i += 2;
        else {
          if (src[i] === '\n') out += '\n';
          i++;
        }
      }
      i++;
    } else {
      out += src[i];
      i++;
    }
  }
  return out;
}

const code = stripCommentsAndStrings(rawCode);

const BUILTINS = new Set([
  'tauriInvoke', 'window', 'document', 'console', 'alert', 'confirm', 'prompt',
  'fetch', 'URL', 'Blob', 'Uint8Array', 'Uint16Array', 'Uint32Array', 'Int8Array', 'Int16Array', 'Int32Array', 'Float32Array', 'Float64Array',
  'Math', 'JSON', 'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'encodeURI', 'decodeURI', 'encodeURIComponent', 'decodeURIComponent',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame',
  'Image', 'Path2D', 'Promise', 'Error', 'TypeError', 'RangeError', 'Map', 'Set', 'Array', 'Object', 'String', 'Number', 'Boolean', 'RegExp', 'Date',
  'Event', 'CustomEvent', 'FileReader', 'DOMParser', 'FormData', 'Headers', 'Request', 'Response', 'navigator', 'crypto',
  'atob', 'btoa', 'structuredClone', 'queueMicrotask', 'eval', 'Function',
  'if', 'for', 'while', 'switch', 'catch', 'import', 'return', 'super'
]);

const declared = new Set();
// 파라미터나 콜백 인자 등도 고려 (resolve, reject 등)
const fnRegex = /(?:async\s+)?function\s+([a-zA-Z0-9_$]+)\s*\(/g;
let m;
while ((m = fnRegex.exec(code)) !== null) declared.add(m[1]);

const varRegex = /(?:const|let|var)\s+([a-zA-Z0-9_$]+)\s*=/g;
while ((m = varRegex.exec(code)) !== null) declared.add(m[1]);

// 콜백 매개변수: new Promise((resolve, reject) => ...
const promiseRegex = /new\s+Promise\s*\(\s*(?:async\s*)?\(\s*([a-zA-Z0-9_$]+)\s*,\s*([a-zA-Z0-9_$]+)\s*\)/g;
while ((m = promiseRegex.exec(code)) !== null) {
  declared.add(m[1]);
  declared.add(m[2]);
}

// async ( ... ) => 에서 regex가 async( 를 함수 호출로 오인하는 것 방지
// (?<!\basync\s*)\b([a-zA-Z0-9_$]+)\s*\(
const callRegex = /(?<![.\w$])([a-zA-Z0-9_$]+)\s*\(/g;
const calls = new Map();
while ((m = callRegex.exec(code)) !== null) {
  const name = m[1];
  if (name === 'async') continue; // async (params) => {...}
  if (!BUILTINS.has(name)) {
    calls.set(name, (calls.get(name) || 0) + 1);
  }
}

const undefinedCalls = [];
for (const [name, count] of calls.entries()) {
  if (!declared.has(name)) {
    // 라인 번호 찾기
    const lines = [];
    rawCode.split('\n').forEach((line, idx) => {
      // 단독 호출 패턴
      const r = new RegExp(`(?<![.\\w$])${name}\\s*\\(`, 'g');
      if (r.test(line)) {
        lines.push(idx + 1);
      }
    });
    undefinedCalls.push({ name, count, lines });
  }
}

console.log('미정의 호출 검사 결과:');
if (undefinedCalls.length === 0) {
  console.log(' -> 미정의 호출 0건 (모두 정상)');
} else {
  for (const item of undefinedCalls) {
    console.log(` -> ${item.name} (${item.count}회) - 라인: ${item.lines.join(', ')}`);
  }
}
