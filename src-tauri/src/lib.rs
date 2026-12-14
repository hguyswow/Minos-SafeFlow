use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

pub const DEFAULT_STATE: &str = r#"{
  "settings": {
    "siteName": "OO 건설현장 공사",
    "contractor": "㈜바람종합건설",
    "educator": "안전관리자 : 강민호",
    "defaultPlace": "안전교육장"
  },
  "stamps": {
    "charge": "",
    "safety": "",
    "director": ""
  },
  "currentSessionId": "session_sample",
  "sessions": [
    {
      "id": "session_sample",
      "name": "2026-11-02 신규채용자교육",
      "category": "안전",
      "eduType": "newhire",
      "specialWorks": [],
      "date": "2026-11-02",
      "place": "안전교육장",
      "headcount": 6,
      "timeText": "2시간(08:00~10:00)",
      "msdsTimeText": "1시간(10:00~11:00)",
      "includeMsds": true,
      "photos": ["sample_photo_1.jpg", "sample_photo_2.jpg"],
      "extraNote": "- 법적 포함 사항 외에는 현장 여건에 맞게 조율 및 추가하여 작성 가능.",
      "selectedAttaches": [],
      "attachOverlays": [],
      "evidence": {
        "enabled": false,
        "perPage": 4,
        "items": []
      }
    }
  ]
}"#;

/// 파일명 경로 조작 검증 방어 함수
pub fn validate_image_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("파일명이 비어 있습니다.".to_string());
    }
    if trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains("..") || trimmed.contains('\0') {
        return Err(format!("잘못된 파일명 문자 또는 경로 조작 시도가 감지되었습니다: {}", trimmed));
    }
    let p = Path::new(trimmed);
    if let Some(fname) = p.file_name() {
        if fname != trimmed {
            return Err("파일명에 부적절한 경로 요소가 포함되어 있습니다.".to_string());
        }
    } else {
        return Err("유효하지 않은 파일명입니다.".to_string());
    }
    if trimmed.starts_with('.') {
        return Err("파일명은 점(.)으로 시작할 수 없습니다.".to_string());
    }
    let ext = p.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "png" | "jpg" | "jpeg" | "gif" | "bmp" | "webp" => Ok(trimmed.to_string()),
        _ => Err(format!("지원되지 않는 이미지 확장자입니다: {}", ext)),
    }
}

/// 디렉터리 보장 헬퍼
pub fn ensure_parent_dir(path: &Path) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.exists() {
            fs::create_dir_all(parent).map_err(|e| format!("디렉터리 생성 실패: {}", e))?;
        }
    }
    Ok(())
}

/// 원자적 파일 쓰기 (임시 파일 작성 후 rename)
pub fn atomic_write_file(target_path: &Path, bytes: &[u8]) -> Result<(), String> {
    ensure_parent_dir(target_path)?;

    let tmp_path = target_path.with_extension(format!(
        "tmp.{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    ));

    {
        let mut file = File::create(&tmp_path)
            .map_err(|e| format!("임시 파일 생성 실패: {}", e))?;
        file.write_all(bytes)
            .map_err(|e| format!("임시 파일 쓰기 실패: {}", e))?;
        file.sync_all()
            .map_err(|e| format!("임시 파일 동기화 실패: {}", e))?;
    }

    fs::rename(&tmp_path, target_path)
        .map_err(|e| format!("원자적 파일 교체 실패: {}", e))?;

    Ok(())
}

/// 안전한 상태 파일 읽기 (없거나 손상 시 기본값 복원)
pub fn safe_read_state(state_path: &Path) -> String {
    if !state_path.exists() {
        return DEFAULT_STATE.to_string();
    }

    match fs::read_to_string(state_path) {
        Ok(content) => {
            if serde_json::from_str::<serde_json::Value>(&content).is_ok() {
                content
            } else {
                eprintln!("[safe_read_state] state.json 데이터 손상 감지, 기본값 반환");
                DEFAULT_STATE.to_string()
            }
        }
        Err(e) => {
            eprintln!("[safe_read_state] 파일 읽기 실패, 기본값 반환: {}", e);
            DEFAULT_STATE.to_string()
        }
    }
}

/// app_data_dir/images 디렉터리 반환 및 자동 생성
fn get_images_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let images_dir = base.join("images");
    if !images_dir.exists() {
        fs::create_dir_all(&images_dir).map_err(|e| format!("images 디렉터리 생성 실패: {}", e))?;
    }
    Ok(images_dir)
}

/// state.json 파일 경로 반환
fn get_state_path(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    ensure_parent_dir(&base.join("state.json"))?;
    Ok(base.join("state.json"))
}

#[tauri::command]
fn load_state(app: AppHandle) -> String {
    match get_state_path(&app) {
        Ok(p) => safe_read_state(&p),
        Err(e) => {
            eprintln!("[load_state] 경로 오류, 기본값 반환: {}", e);
            DEFAULT_STATE.to_string()
        }
    }
}

#[tauri::command]
fn save_state(app: AppHandle, json: String) -> Result<(), String> {
    // JSON 문법 유효성 사전 검사
    let _: serde_json::Value = serde_json::from_str(&json)
        .map_err(|e| format!("유효하지 않은 JSON 포맷입니다: {}", e))?;

    let state_path = get_state_path(&app)?;
    atomic_write_file(&state_path, json.as_bytes())
}

#[tauri::command]
fn save_image(app: AppHandle, name: String, bytes: Vec<u8>) -> Result<String, String> {
    let safe_name = validate_image_name(&name)?;
    let images_dir = get_images_dir(&app)?;
    let dest_path = images_dir.join(&safe_name);

    atomic_write_file(&dest_path, &bytes)?;
    Ok(safe_name)
}

#[tauri::command]
fn read_image(app: AppHandle, name: String) -> Result<Vec<u8>, String> {
    let safe_name = validate_image_name(&name)?;
    let images_dir = get_images_dir(&app)?;
    let target_path = images_dir.join(&safe_name);

    if target_path.exists() {
        return fs::read(&target_path).map_err(|e| format!("이미지 파일 읽기 실패: {}", e));
    }

    Err(format!("이미지 파일을 찾을 수 없습니다: {}", safe_name))
}

#[tauri::command]
fn delete_image(app: AppHandle, name: String) -> Result<(), String> {
    let safe_name = validate_image_name(&name)?;
    let images_dir = get_images_dir(&app)?;
    let target_path = images_dir.join(&safe_name);

    if target_path.exists() {
        fs::remove_file(&target_path).map_err(|e| format!("이미지 삭제 실패: {}", e))?;
    }
    Ok(())
}

// ==========================================================================
// NW-17: 자동 백업(세션·사진) + 복원 명령
// ==========================================================================

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, PartialEq)]
pub struct BackupInfo {
    pub folder_name: String,
    pub path: String,
    pub file_count: usize,
    pub total_bytes: u64,
    pub created_at: String,
}

/// 백업 폴더명 형식 검증: backup_YYYYMMDD_HHMMSS (정확히 22자, 숫자와 언더스코어)
pub fn is_backup_folder_name(name: &str) -> bool {
    if !name.starts_with("backup_") || name.len() != 22 {
        return false;
    }
    let suffix = &name[7..];
    let parts: Vec<&str> = suffix.split('_').collect();
    if parts.len() != 2 || parts[0].len() != 8 || parts[1].len() != 6 {
        return false;
    }
    parts[0].chars().all(|c| c.is_ascii_digit()) && parts[1].chars().all(|c| c.is_ascii_digit())
}

/// 사전 복원 보관 폴더명 형식 검증: pre_restore_YYYYMMDD_HHMMSS (정확히 27자, 숫자와 언더스코어)
pub fn is_pre_restore_folder_name(name: &str) -> bool {
    if !name.starts_with("pre_restore_") || name.len() != 27 {
        return false;
    }
    let suffix = &name[12..];
    let parts: Vec<&str> = suffix.split('_').collect();
    if parts.len() != 2 || parts[0].len() != 8 || parts[1].len() != 6 {
        return false;
    }
    parts[0].chars().all(|c| c.is_ascii_digit()) && parts[1].chars().all(|c| c.is_ascii_digit())
}

/// 현재 타임스탬프 문자열 반환 (KST 기준 YYYYMMDD_HHMMSS)
pub fn current_timestamp_str() -> String {
    let now = std::time::SystemTime::now();
    let duration = now.duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
    let secs = duration.as_secs();

    // UTC+9 한국 표준시 (+32400초)
    let kst_secs = secs + 9 * 3600;
    let days = kst_secs / 86400;
    let time_of_day = kst_secs % 86400;

    let hour = time_of_day / 3600;
    let minute = (time_of_day % 3600) / 60;
    let second = time_of_day % 60;

    let mut year = 1970;
    let mut d = days;

    loop {
        let is_leap = (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0);
        let days_in_year = if is_leap { 366 } else { 365 };
        if d >= days_in_year {
            d -= days_in_year;
            year += 1;
        } else {
            break;
        }
    }

    let is_leap = (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0);
    let days_in_months = if is_leap {
        [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    } else {
        [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    };

    let mut month = 1;
    for &dim in days_in_months.iter() {
        if d >= dim {
            d -= dim;
            month += 1;
        } else {
            break;
        }
    }
    let day = d + 1;

    format!("{:04}{:02}{:02}_{:02}{:02}{:02}", year, month, day, hour, minute, second)
}

/// 디렉터리 내 재귀 복사 및 파일 수/바이트 집계
pub fn copy_dir_all(src: &Path, dst: &Path, count: &mut usize, bytes: &mut u64) -> Result<(), String> {
    if !dst.exists() {
        fs::create_dir_all(dst).map_err(|e| format!("디렉터리 생성 실패 ({:?}): {}", dst, e))?;
    }
    if !src.exists() {
        return Ok(());
    }
    for entry in fs::read_dir(src).map_err(|e| format!("디렉터리 읽기 실패 ({:?}): {}", src, e))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let entry_path = entry.path();
        let target_path = dst.join(entry.file_name());

        if entry_path.is_dir() {
            copy_dir_all(&entry_path, &target_path, count, bytes)?;
        } else if entry_path.is_file() {
            let meta = fs::metadata(&entry_path).map_err(|e| e.to_string())?;
            fs::copy(&entry_path, &target_path)
                .map_err(|e| format!("파일 복사 실패 ({:?} -> {:?}): {}", entry_path, target_path, e))?;
            *count += 1;
            *bytes += meta.len();
        }
    }
    Ok(())
}

/// 디렉터리 파일 수 및 바이트 재귀 집계
pub fn tally_dir(dir: &Path, count: &mut usize, bytes: &mut u64) -> Result<(), String> {
    if !dir.exists() {
        return Ok(());
    }
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let p = entry.path();
        if p.is_dir() {
            tally_dir(&p, count, bytes)?;
        } else if p.is_file() {
            if let Ok(m) = fs::metadata(&p) {
                *count += 1;
                *bytes += m.len();
            }
        }
    }
    Ok(())
}

/// 백업 폴더 정리 (최신 max_keep개만 보관, backup_* 패턴만 삭제, 다른 폴더/.tmp_ 절대 미변경)
pub fn prune_old_backups(dest_root: &Path, max_keep: usize) -> Result<(), String> {
    if !dest_root.exists() {
        return Ok(());
    }
    let mut backup_dirs = Vec::new();
    for entry in fs::read_dir(dest_root).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let file_type = entry.file_type().map_err(|e| e.to_string())?;
        if file_type.is_dir() {
            let file_name = entry.file_name().to_string_lossy().to_string();
            if is_backup_folder_name(&file_name) {
                backup_dirs.push(file_name);
            }
        }
    }

    // 최신순 정렬 (이름 역순)
    backup_dirs.sort_by(|a, b| b.cmp(a));

    if backup_dirs.len() > max_keep {
        for old_dir_name in &backup_dirs[max_keep..] {
            let old_path = dest_root.join(old_dir_name);
            let _ = fs::remove_dir_all(&old_path);
        }
    }
    Ok(())
}

/// 복원 전 자동 보관 폴더 정리 (최신 max_keep개만 보관, pre_restore_* 패턴만 삭제, backup_* 및 기타 파일 절대 미변경)
pub fn prune_pre_restore_backups(dest_root: &Path, max_keep: usize) -> Result<(), String> {
    if !dest_root.exists() {
        return Ok(());
    }
    let mut pre_restore_dirs = Vec::new();
    for entry in fs::read_dir(dest_root).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let file_type = entry.file_type().map_err(|e| e.to_string())?;
        if file_type.is_dir() {
            let file_name = entry.file_name().to_string_lossy().to_string();
            if is_pre_restore_folder_name(&file_name) {
                pre_restore_dirs.push(file_name);
            }
        }
    }

    pre_restore_dirs.sort_by(|a, b| b.cmp(a));

    if pre_restore_dirs.len() > max_keep {
        for old_dir_name in &pre_restore_dirs[max_keep..] {
            let old_path = dest_root.join(old_dir_name);
            let _ = fs::remove_dir_all(&old_path);
        }
    }
    Ok(())
}

fn resolve_dest_root(app: &AppHandle, dest_root: &str) -> Result<PathBuf, String> {
    let trimmed = dest_root.trim();
    let root = if trimmed.is_empty() {
        app.path().document_dir()
            .map_err(|e| format!("문서 디렉터리 경로 확인 실패: {}", e))?
            .join("안전교육출력기_백업")
    } else {
        PathBuf::from(trimmed)
    };
    if !root.exists() {
        fs::create_dir_all(&root).map_err(|e| format!("백업 저장 폴더 생성 실패 ({:?}): {}", root, e))?;
    }
    Ok(root)
}

#[tauri::command]
fn backup_now(app: AppHandle, dest_root: String) -> Result<BackupInfo, String> {
    let dest_dir = resolve_dest_root(&app, &dest_root)?;
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;

    let ts = current_timestamp_str();
    let final_name = format!("backup_{}", ts);
    let tmp_name = format!(".tmp_backup_{}_{}", ts, std::process::id());

    let tmp_dir = dest_dir.join(&tmp_name);
    let final_dir = dest_dir.join(&final_name);

    if tmp_dir.exists() {
        let _ = fs::remove_dir_all(&tmp_dir);
    }
    fs::create_dir_all(&tmp_dir).map_err(|e| format!("임시 백업 폴더 생성 실패: {}", e))?;

    let mut file_count = 0usize;
    let mut total_bytes = 0u64;

    // 1. state.json 복사
    let state_file = app_data.join("state.json");
    if state_file.exists() {
        let meta = fs::metadata(&state_file).map_err(|e| e.to_string())?;
        fs::copy(&state_file, tmp_dir.join("state.json"))
            .map_err(|e| format!("state.json 백업 복사 실패: {}", e))?;
        file_count += 1;
        total_bytes += meta.len();
    }

    // 2. images/ 복사
    let images_src = app_data.join("images");
    if images_src.exists() {
        let images_dst = tmp_dir.join("images");
        copy_dir_all(&images_src, &images_dst, &mut file_count, &mut total_bytes)?;
    }

    // 3. 완료 시 rename
    fs::rename(&tmp_dir, &final_dir).map_err(|e| format!("백업 폴더 완료 처리 실패: {}", e))?;

    // 4. 14개 보관 정책
    let _ = prune_old_backups(&dest_dir, 14);

    Ok(BackupInfo {
        folder_name: final_name,
        path: final_dir.to_string_lossy().to_string(),
        file_count,
        total_bytes,
        created_at: format!("{}-{}-{} {}:{}:{}", &ts[0..4], &ts[4..6], &ts[6..8], &ts[9..11], &ts[11..13], &ts[13..15]),
    })
}

#[tauri::command]
fn list_backups(app: AppHandle, dest_root: String) -> Result<Vec<BackupInfo>, String> {
    let dest_dir = resolve_dest_root(&app, &dest_root)?;
    if !dest_dir.exists() {
        return Ok(Vec::new());
    }

    let mut list = Vec::new();
    for entry in fs::read_dir(&dest_dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        if entry.file_type().map_err(|e| e.to_string())?.is_dir() {
            let name = entry.file_name().to_string_lossy().to_string();
            if is_backup_folder_name(&name) {
                let dir_path = entry.path();
                let mut count = 0usize;
                let mut bytes = 0u64;

                let state_file = dir_path.join("state.json");
                if state_file.exists() {
                    if let Ok(meta) = fs::metadata(&state_file) {
                        count += 1;
                        bytes += meta.len();
                    }
                }
                let img_dir = dir_path.join("images");
                if img_dir.exists() {
                    let _ = tally_dir(&img_dir, &mut count, &mut bytes);
                }

                let ts = &name[7..];
                let created_at = if ts.len() == 15 {
                    format!("{}-{}-{} {}:{}:{}", &ts[0..4], &ts[4..6], &ts[6..8], &ts[9..11], &ts[11..13], &ts[13..15])
                } else {
                    name.clone()
                };

                list.push(BackupInfo {
                    folder_name: name,
                    path: dir_path.to_string_lossy().to_string(),
                    file_count: count,
                    total_bytes: bytes,
                    created_at,
                });
            }
        }
    }

    list.sort_by(|a, b| b.folder_name.cmp(&a.folder_name));
    Ok(list)
}

pub fn restore_backup_internal(app_data: &Path, dest_dir: &Path, backup_folder_name: &str) -> Result<(), String> {
    let folder_name = backup_folder_name.trim();

    // 1. 경로 순회 방어
    if !is_backup_folder_name(folder_name) {
        return Err("허용되지 않은 백업 폴더명입니다. (경로 조작 거부)".to_string());
    }

    let backup_dir = dest_dir.join(folder_name);
    if !backup_dir.exists() || !backup_dir.is_dir() {
        return Err("지정한 백업 폴더가 존재하지 않습니다.".to_string());
    }

    let backup_state_file = backup_dir.join("state.json");
    if !backup_state_file.exists() {
        return Err("백업 폴더에 state.json이 존재하지 않습니다.".to_string());
    }

    // 2. 백업의 state.json 읽기 & JSON 파싱 검증을 pre_restore 보관보다 먼저 수행 (실패 시 현재 앱 데이터 절대 불변)
    let state_bytes = fs::read(&backup_state_file)
        .map_err(|e| format!("백업 state.json 읽기 실패: {}", e))?;
    let _: serde_json::Value = serde_json::from_slice(&state_bytes)
        .map_err(|e| format!("백업 state.json의 JSON 형식이 올바르지 않습니다: {}", e))?;

    // 3. 백업의 images 존재 및 디렉터리 접근 가능 여부 사전 확인
    let backup_images = backup_dir.join("images");
    if backup_images.exists() {
        if !backup_images.is_dir() {
            return Err("백업 폴더의 images 항목이 디렉터리가 아닙니다.".to_string());
        }
        fs::read_dir(&backup_images)
            .map_err(|e| format!("백업 images 디렉터리 접근 실패: {}", e))?;
    }

    // 4. 복원 직전 현재 상태를 pre_restore_* 로 자동 보관 (하나라도 실패하면 즉시 Err 반환하고 현재 앱 데이터는 불변)
    let ts = current_timestamp_str();
    let pre_restore_name = format!("pre_restore_{}", ts);
    let pre_restore_dir = dest_dir.join(&pre_restore_name);

    if pre_restore_dir.exists() {
        return Err(format!("자동 보관 폴더가 이미 존재합니다: {:?}", pre_restore_dir));
    }
    fs::create_dir_all(&pre_restore_dir)
        .map_err(|e| format!("복원 전 자동 보관 폴더 생성 실패: {}", e))?;

    let cur_state = app_data.join("state.json");
    if cur_state.exists() {
        fs::copy(&cur_state, pre_restore_dir.join("state.json"))
            .map_err(|e| format!("복원 전 현재 state.json 보관 실패: {}", e))?;
    }

    let cur_images = app_data.join("images");
    if cur_images.exists() {
        let mut dummy_count = 0;
        let mut dummy_bytes = 0;
        copy_dir_all(&cur_images, &pre_restore_dir.join("images"), &mut dummy_count, &mut dummy_bytes)
            .map_err(|e| format!("복원 전 현재 images 보관 실패: {}", e))?;
    }

    // pre_restore_* 폴더도 최근 5개만 남기도록 정리
    let _ = prune_pre_restore_backups(dest_dir, 5);

    // 5. 실제 복원 적용 (현재 앱 데이터 원자적 교체)
    let target_state = app_data.join("state.json");
    atomic_write_file(&target_state, &state_bytes)?;

    let target_images = app_data.join("images");
    if !target_images.exists() {
        fs::create_dir_all(&target_images)
            .map_err(|e| format!("대상 images 폴더 생성 실패: {}", e))?;
    }

    if backup_images.exists() {
        // 기존 images 비우고 백업 내용으로 교체
        if let Ok(entries) = fs::read_dir(&target_images) {
            for entry in entries.flatten() {
                let _ = fs::remove_file(entry.path());
            }
        }
        let mut c = 0;
        let mut b = 0;
        copy_dir_all(&backup_images, &target_images, &mut c, &mut b)
            .map_err(|e| format!("이미지 복원 실패: {}", e))?;
    }

    Ok(())
}

#[tauri::command]
fn restore_backup(app: AppHandle, dest_root: String, backup_folder_name: String) -> Result<(), String> {
    let dest_dir = resolve_dest_root(&app, &dest_root)?;
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    restore_backup_internal(&app_data, &dest_dir, &backup_folder_name)
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            load_state,
            save_state,
            save_image,
            read_image,
            delete_image,
            backup_now,
            list_backups,
            restore_backup
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn test_validate_image_name_valid() {
        assert!(validate_image_name("stamp_charge.png").is_ok());
        assert!(validate_image_name("my_photo_123.jpg").is_ok());
        assert!(validate_image_name("test.webp").is_ok());
    }

    #[test]
    fn test_validate_image_name_traversal_attacks() {
        assert!(validate_image_name("../secret.txt").is_err());
        assert!(validate_image_name("..\\secret.png").is_err());
        assert!(validate_image_name("/etc/passwd.png").is_err());
        assert!(validate_image_name("sub/folder.png").is_err());
        assert!(validate_image_name("test\0injection.png").is_err());
        assert!(validate_image_name(".hidden.png").is_err());
        assert!(validate_image_name("bad_file.exe").is_err());
        assert!(validate_image_name("").is_err());
    }

    #[test]
    fn test_atomic_write_and_recovery() {
        let temp_dir = std::env::temp_dir().join(format!("newworker_test_{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let state_file = temp_dir.join("state.json");

        // 1. 미존재 시 DEFAULT_STATE 반환
        assert_eq!(safe_read_state(&state_file), DEFAULT_STATE);

        // 2. 정상 원자적 쓰기
        let valid_json = r#"{"settings":{"siteName":"테스트현장"}}"#;
        assert!(atomic_write_file(&state_file, valid_json.as_bytes()).is_ok());
        assert_eq!(safe_read_state(&state_file), valid_json);

        // 3. 파일 손상 시 DEFAULT_STATE 복원
        let mut f = File::create(&state_file).unwrap();
        f.write_all(b"broken corrupted json {{{").unwrap();
        drop(f);
        assert_eq!(safe_read_state(&state_file), DEFAULT_STATE);

        // 정리
        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_is_backup_folder_name() {
        assert!(is_backup_folder_name("backup_20261117_112530"));
        assert!(!is_backup_folder_name("backup_20261117_11253")); // 길이 부족
        assert!(!is_backup_folder_name("backup_20261117_1125300")); // 길이 초과
        assert!(!is_backup_folder_name(".tmp_backup_20261117_112530")); // 임시 폴더
        assert!(!is_backup_folder_name("backup_20261117-112530")); // 하이픈
        assert!(!is_backup_folder_name("../backup_20261117_112530")); // 경로 순회
        assert!(!is_backup_folder_name("pre_restore_20261117_112530")); // pre_restore는 백업 폴더 대상 아님
    }

    #[test]
    fn test_prune_backups_keeps_14() {
        let temp_dir = std::env::temp_dir().join(format!("newworker_prune_test_{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir_all(&temp_dir).unwrap();

        // 18개 백업 폴더 생성 (01 ~ 18)
        for i in 1..=18 {
            let name = format!("backup_20261117_{:02}0000", i);
            fs::create_dir_all(temp_dir.join(&name)).unwrap();
        }

        // 보존 대상이 아닌 사용자 파일 및 .tmp 폴더 생성 (절대 지워지면 안 됨)
        let other_file = temp_dir.join("user_notes.txt");
        fs::write(&other_file, b"important").unwrap();
        let tmp_folder = temp_dir.join(".tmp_backup_working");
        fs::create_dir_all(&tmp_folder).unwrap();

        // 14개 보관 정책 실행
        prune_old_backups(&temp_dir, 14).unwrap();

        // 18개 중 최신 14개(05~18)는 보존되고, 오래된 4개(01~04)는 삭제되어야 함
        for i in 1..=4 {
            let name = format!("backup_20261117_{:02}0000", i);
            assert!(!temp_dir.join(&name).exists(), "오래된 백업 {}가 삭제되지 않았습니다", name);
        }
        for i in 5..=18 {
            let name = format!("backup_20261117_{:02}0000", i);
            assert!(temp_dir.join(&name).exists(), "최신 백업 {}가 보존되지 않았습니다", name);
        }

        // 사용자 파일 및 .tmp_ 폴더는 그대로 보존
        assert!(other_file.exists(), "사용자 파일이 삭제되었습니다!");
        assert!(tmp_folder.exists(), "임시 폴더가 삭제되었습니다!");

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_restore_rejects_path_traversal() {
        assert!(!is_backup_folder_name(".."));
        assert!(!is_backup_folder_name("../backup_20261117_112530"));
        assert!(!is_backup_folder_name("backup_20261117_112530/../../"));
        assert!(!is_backup_folder_name("C:\\Windows\\System32"));
    }

    #[test]
    fn test_backup_and_restore_integrity() {
        let temp_dir = std::env::temp_dir().join(format!("newworker_integ_test_{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let app_data = temp_dir.join("app_data");
        let dest_root = temp_dir.join("backups");
        fs::create_dir_all(&app_data).unwrap();
        fs::create_dir_all(&dest_root).unwrap();

        // 1. 소스 데이터 생성
        let state_content = r#"{"settings":{"siteName":"백업복원테스트"}}"#;
        fs::write(app_data.join("state.json"), state_content).unwrap();
        let images_dir = app_data.join("images");
        fs::create_dir_all(&images_dir).unwrap();
        fs::write(images_dir.join("photo1.jpg"), b"fake_photo_bytes_123").unwrap();

        // 2. 백업 복사 시뮬레이션
        let backup_name = "backup_20261117_120000";
        let backup_dir = dest_root.join(backup_name);
        fs::create_dir_all(&backup_dir).unwrap();
        fs::copy(app_data.join("state.json"), backup_dir.join("state.json")).unwrap();
        let mut cnt = 0;
        let mut bts = 0;
        copy_dir_all(&images_dir, &backup_dir.join("images"), &mut cnt, &mut bts).unwrap();

        // 3. 소스 데이터 변경/훼손
        fs::write(app_data.join("state.json"), r#"{"settings":{"siteName":"훼손된상태"}}"#).unwrap();
        fs::remove_file(images_dir.join("photo1.jpg")).unwrap();

        // 4. 복원 실행
        let restored_state = fs::read(backup_dir.join("state.json")).unwrap();
        atomic_write_file(&app_data.join("state.json"), &restored_state).unwrap();
        let mut c = 0;
        let mut b = 0;
        copy_dir_all(&backup_dir.join("images"), &images_dir, &mut c, &mut b).unwrap();

        // 5. 복원 무결성 검증
        let state_after = fs::read_to_string(app_data.join("state.json")).unwrap();
        assert_eq!(state_after, state_content);
        assert!(images_dir.join("photo1.jpg").exists());
        assert_eq!(fs::read(images_dir.join("photo1.jpg")).unwrap(), b"fake_photo_bytes_123");

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_is_pre_restore_folder_name() {
        assert!(is_pre_restore_folder_name("pre_restore_20261117_112530"));
        assert!(!is_pre_restore_folder_name("backup_20261117_112530"));
        assert!(!is_pre_restore_folder_name("pre_restore_20261117"));
        assert!(!is_pre_restore_folder_name(".."));
    }

    #[test]
    fn test_restore_fails_when_pre_restore_fails_leaves_app_data_intact() {
        let temp_dir = std::env::temp_dir().join(format!("newworker_pre_fail_test_{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let app_data = temp_dir.join("app_data");
        let dest_root = temp_dir.join("backups");
        fs::create_dir_all(&app_data).unwrap();
        fs::create_dir_all(&dest_root).unwrap();

        // 1. 현재 앱 데이터
        let original_state = r#"{"settings":{"siteName":"보존되어야할기존데이터"}}"#;
        fs::write(app_data.join("state.json"), original_state).unwrap();
        let cur_images = app_data.join("images");
        fs::create_dir_all(&cur_images).unwrap();
        fs::write(cur_images.join("preserve.jpg"), b"original_image_bytes").unwrap();

        // 2. 정상 백업 생성
        let backup_name = "backup_20261117_120000";
        let backup_dir = dest_root.join(backup_name);
        fs::create_dir_all(&backup_dir).unwrap();
        fs::write(backup_dir.join("state.json"), r#"{"settings":{"siteName":"새로운백업데이터"}}"#).unwrap();

        // 3. pre_restore 생성 실패를 유도: 충돌하는 파일 생성
        let ts = current_timestamp_str();
        let pre_restore_file = dest_root.join(format!("pre_restore_{}", ts));
        fs::write(&pre_restore_file, b"blocking file to prevent dir creation").unwrap();

        // 4. 복원 실행 -> Err 발생해야 함
        let res = restore_backup_internal(&app_data, &dest_root, backup_name);
        assert!(res.is_err(), "pre_restore 실패 시 restore가 Err를 반환해야 합니다: {:?}", res);

        // 5. 앱 데이터가 절대 변하지 않았는지 검증
        let state_after = fs::read_to_string(app_data.join("state.json")).unwrap();
        assert_eq!(state_after, original_state, "현재 state.json이 훼손되었습니다!");
        assert!(cur_images.join("preserve.jpg").exists(), "기존 이미지가 삭제되었습니다!");
        assert_eq!(fs::read(cur_images.join("preserve.jpg")).unwrap(), b"original_image_bytes");

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_restore_fails_on_corrupt_state_leaves_app_data_intact() {
        let temp_dir = std::env::temp_dir().join(format!("newworker_corrupt_test_{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let app_data = temp_dir.join("app_data");
        let dest_root = temp_dir.join("backups");
        fs::create_dir_all(&app_data).unwrap();
        fs::create_dir_all(&dest_root).unwrap();

        let original_state = r#"{"settings":{"siteName":"원래앱상태"}}"#;
        fs::write(app_data.join("state.json"), original_state).unwrap();
        let cur_images = app_data.join("images");
        fs::create_dir_all(&cur_images).unwrap();
        fs::write(cur_images.join("intact.png"), b"intact_bytes").unwrap();

        // 손상된 JSON을 가진 백업 생성
        let backup_name = "backup_20261117_150000";
        let backup_dir = dest_root.join(backup_name);
        fs::create_dir_all(&backup_dir).unwrap();
        fs::write(backup_dir.join("state.json"), "{ invalid corrupt json state ...").unwrap();

        // 복원 실행 -> Err 발생해야 함
        let res = restore_backup_internal(&app_data, &dest_root, backup_name);
        assert!(res.is_err(), "손상된 백업은 restore가 Err여야 합니다");

        // 앱 데이터 불변 확인
        assert_eq!(fs::read_to_string(app_data.join("state.json")).unwrap(), original_state);
        assert!(cur_images.join("intact.png").exists());
        assert_eq!(fs::read(cur_images.join("intact.png")).unwrap(), b"intact_bytes");

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_prune_pre_restore_keeps_5() {
        let temp_dir = std::env::temp_dir().join(format!("newworker_prune_pre_test_{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        fs::create_dir_all(&temp_dir).unwrap();

        // 8개의 pre_restore_* 폴더 생성 (01 ~ 08)
        for i in 1..=8 {
            let name = format!("pre_restore_20261117_{:02}0000", i);
            fs::create_dir_all(temp_dir.join(&name)).unwrap();
        }

        // 보존되어야 할 backup_* 폴더 및 다른 파일
        let backup_dir = temp_dir.join("backup_20261117_010000");
        fs::create_dir_all(&backup_dir).unwrap();
        let memo_file = temp_dir.join("important_memo.txt");
        fs::write(&memo_file, b"preserve me").unwrap();

        // prune 실행 (최신 5개 보존)
        prune_pre_restore_backups(&temp_dir, 5).unwrap();

        // 오래된 01~03 삭제 확인
        for i in 1..=3 {
            let name = format!("pre_restore_20261117_{:02}0000", i);
            assert!(!temp_dir.join(&name).exists(), "오래된 pre_restore {}가 남아있습니다", name);
        }
        // 최신 04~08 보존 확인
        for i in 4..=8 {
            let name = format!("pre_restore_20261117_{:02}0000", i);
            assert!(temp_dir.join(&name).exists(), "최신 pre_restore {}가 삭제되었습니다", name);
        }

        // backup_ 및 사용자 파일 보존 확인
        assert!(backup_dir.exists(), "backup_ 폴더가 삭제되었습니다!");
        assert!(memo_file.exists(), "사용자 파일이 삭제되었습니다!");

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
