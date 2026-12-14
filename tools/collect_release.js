// 빌드 산출물(설치 파일)을 프로젝트 루트 release/ 로 복사한다. 사용: npm run build:release
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const nsisDir = path.join(root, "src-tauri", "target", "release", "bundle", "nsis");
const outDir = path.join(root, "release");
const version = require(path.join(root, "package.json")).version;

if (!fs.existsSync(nsisDir)) {
  console.error("nsis 빌드 폴더가 없습니다:", nsisDir);
  process.exit(1);
}
const files = fs.readdirSync(nsisDir).filter((f) => f.endsWith(`_${version}_x64-setup.exe`));
if (files.length === 0) {
  console.error(`버전 ${version} 설치 파일을 찾지 못했습니다.`);
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });
for (const f of files) {
  fs.copyFileSync(path.join(nsisDir, f), path.join(outDir, f));
  console.log("복사됨:", path.join("release", f));
}
