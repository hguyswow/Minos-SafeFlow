/**
 * newworker - 안전교육 실시결과 갑지 및 첨부 출력기
 * 메인 애플리케이션 로직 (NW-2 지원)
 */

// HTML 이스케이프 헬퍼 (XSS 방어)
function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// 전역 상태
const appState = {
  settings: {
    siteName: "OO 건설현장 공사",
    contractor: "㈜바람종합건설",
    educator: "안전관리자 : 강민호",
    defaultPlace: "안전교육장",
    contentZoom: 1.0,
    backupDir: "",
    autoBackup: true,
    lastBackupAt: "",
    gapjiCollapsed: { c1: false, c2: false, c3: false, c4: false }
  },
  stamps: {
    charge: "sample_stamp_1.png",
    safety: "",
    director: "sample_stamp_2.png"
  },
  currentSessionId: "session_1",
  sessions: [
    {
      id: "session_1",
      name: "2026-11-02 신규채용자교육",
      category: "안전",
      eduType: "newhire", // "newhire" | "workchange" | "contractor" | "regular" | "supervisor" | "special"
      specialWorks: [],
      date: "2026-11-02",
      place: "안전교육장",
      headcount: 6,
      timeText: "2시간(08:00~10:00)",
      msdsTimeText: "1시간(10:00~11:00)",
      includeMsds: true,
      showExtra: true,
      contractorSpecial: false,
      attendeeIds: [],
      includeRoster: false,
      rosterExtraBlank: 0,
      workerClass: "daily",
      regularClass: "other",
      shortTermWork: false,
      skipEduHoursCheck: false,
      photos: ["sample_photo_1.jpg", "sample_photo_2.jpg"],
      extraNote: "- 작업환경의 점검 요령과 방법에 관한 사항\n- 붕괴 방지용 구조물 설치 및 안전작업 방법에 관한 사항\n- 재료의 운반 및 취급·설치의 안전기준에 관한 사항\n- 보호구의 종류 및 사용에 관한 사항\n- 소화설비의 설치장소 및 사용방법에 관한 사항\n- 그 밖에 안전·보건관리에 필요한 사항",
      selectedAttaches: [],
      attachOverlays: [],
      lessonSelected: []
    }
  ],
  lessons: [],
  customAttaches: [],
  nextCustomAttachId: 1001,
  hiddenAttachIds: [],
  attachOverrides: {},
  attachLayoutPresets: [],
  msdsUserPresets: [],
  workers: []
};

// 신규채용자교육 [기타 현장 추가] 기본 문구 (법령 개정으로 구 6항목 이관)
const NEWHIRE_DEFAULT_EXTRA = "- 작업환경의 점검 요령과 방법에 관한 사항\n- 붕괴 방지용 구조물 설치 및 안전작업 방법에 관한 사항\n- 재료의 운반 및 취급·설치의 안전기준에 관한 사항\n- 보호구의 종류 및 사용에 관한 사항\n- 소화설비의 설치장소 및 사용방법에 관한 사항\n- 그 밖에 안전·보건관리에 필요한 사항";
const LEGACY_EXTRA_GUIDE_TEXT = "- 법적 포함 사항 외에는 현장 여건에 맞게 조율 및 추가하여 작성 가능.";

// 법적 문구 저장 객체 (data/legal_texts.json 단일 소스에서 로드)
let legalTexts = {
  newhire: { title: "[법적 필수 교육내용]", items: [], extraTitle: "[기타 현장 추가]", defaultExtra: NEWHIRE_DEFAULT_EXTRA, color: "blue" },
  contractor: { title: "[법적 필수 교육내용]", intro: "", items: [], extraTitle: "[기타 현장 추가]", defaultExtra: "", color: "blue" },
  regular: { title: "[법적 필수 교육내용]", items: [], extraTitle: "[기타 현장 추가]", defaultExtra: "", color: "blue" },
  supervisor: { title: "[법적 필수 교육내용]", items: [], extraTitle: "[기타 현장 추가]", defaultExtra: "", color: "blue" },
  msds: { title: "[법적 필수 교육내용]", items: [], extra: "" },
  special: { title: "[법적 필수 교육내용]" }
};

// 특별안전보건교육 40종 데이터 (data/special_edu.json 단일 소스에서 로드)
let specialEduData = {
  common: { title: "<공통 법적 교육내용>", items: [] },
  priority_job_nos: [],
  works: []
};

// NW-43: 교육시간 법정 기준 데이터 (data/edu_hours.json 단일 소스에서 로드, 실패 시 null)
let eduHoursData = null;

// NW-45: MSDS 공종별 프리셋 데이터 (data/msds_presets.json 단일 소스에서 로드, 실패 시 null)
let msdsPresetsData = null;

// Tauri Invoke 브릿지
async function tauriInvoke(cmd, args = {}) {
  try {
    if (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke) {
      return await window.__TAURI__.core.invoke(cmd, args);
    } else if (window.__TAURI__ && window.__TAURI__.invoke) {
      return await window.__TAURI__.invoke(cmd, args);
    }
  } catch (err) {
    console.error(`[Tauri Invoke Error] ${cmd}:`, err);
    throw err;
  }

  // 브라우저 직접 실행 시 Fallback Mock
  return mockHandler(cmd, args);
}

const mockStorage = {
  state: null,
  images: new Map()
};

async function mockHandler(cmd, args) {
  if (cmd === "load_state") {
    if (window.__MOCK_TEST_STATE__) return JSON.stringify(window.__MOCK_TEST_STATE__);
    return mockStorage.state || JSON.stringify(appState);
  }
  if (cmd === "save_state") {
    mockStorage.state = args.json;
    return null;
  }
  if (cmd === "save_image") {
    mockStorage.images.set(args.name, args.bytes);
    return args.name;
  }
  if (cmd === "read_image") {
    const bytes = mockStorage.images.get(args.name);
    if (bytes) return bytes;
    try {
      const res = await fetch(`assets/sample/${args.name}`);
      if (res.ok) {
        const buf = await res.arrayBuffer();
        return Array.from(new Uint8Array(buf));
      }
    } catch (e) { }
    throw new Error("이미지 없음: " + args.name);
  }
  if (cmd === "delete_image") {
    mockStorage.images.delete(args.name);
    return null;
  }
  return null;
}

// UI 헬퍼
function setStatus(text, isError = false) {
  const el = document.getElementById("status-indicator");
  if (!el) return;
  el.textContent = text;
  el.style.color = isError ? "#ef4444" : "#34d399";
}

// 날짜 포맷팅 (YYYY-MM-DD -> M월 D일 YYYY년)
function formatDateKorean(dateStr) {
  if (!dateStr || typeof dateStr !== "string") return "";
  const parts = dateStr.split("-");
  if (parts.length !== 3) return dateStr;
  const year = parts[0];
  const month = parseInt(parts[1], 10);
  const day = parseInt(parts[2], 10);
  if (isNaN(month) || isNaN(day)) return dateStr;
  return `${month}월 ${day}일 ${year}년`;
}

// 현재 활성 세션 객체 가져오기
function getCurrentSession() {
  let session = appState.sessions.find((s) => s.id === appState.currentSessionId);
  if (!session) {
    if (appState.sessions.length === 0) {
      session = createDefaultSession();
      appState.sessions.push(session);
    } else {
      session = appState.sessions[0];
    }
    appState.currentSessionId = session.id;
  }
  if (!session.evidence) {
    session.evidence = { enabled: false, perPage: 4, items: [] };
  }
  if (!Array.isArray(session.evidence.items)) {
    session.evidence.items = [];
  }
  if (!session.evidence.perPage) {
    session.evidence.perPage = 4;
  }
  return session;
}

// ==========================================================================
// NW-26: 세션 이름 자동 부여 및 회차 구분
// ==========================================================================

// 세션 표시 라벨 (순수 함수)
function getSessionDisplayName(session, allSessions) {
  if (!session) return "";

  // 1. 사용자 지정 이름이 있으면 그대로 반환 (공백 trim, 최대 60자)
  if (typeof session.name === "string" && session.name.trim() !== "") {
    return session.name.trim().slice(0, 60);
  }

  // 2. 날짜 확인 (날짜가 비어 있으면 '(날짜 미입력)')
  const rawDate = typeof session.date === "string" ? session.date.trim() : "";
  if (!rawDate) {
    return "(날짜 미입력)";
  }

  // 3. 교육 종류 및 특별교육 라벨
  let eduLabel = "신규채용교육";
  if (session.eduType === "workchange") {
    eduLabel = "작업내용변경교육";
  } else if (session.eduType === "contractor") {
    eduLabel = "특수형태근로종사자교육";
  } else if (session.eduType === "regular") {
    eduLabel = "근로자정기교육";
  } else if (session.eduType === "supervisor") {
    eduLabel = "관리감독자교육";
  } else if (session.eduType === "special") {
    const specialWorks = Array.isArray(session.specialWorks) ? session.specialWorks : [];
    if (specialWorks.length === 0) {
      eduLabel = "특별교육";
    } else {
      const firstKey = specialWorks[0];
      const works = (typeof specialEduData === "object" && specialEduData && Array.isArray(specialEduData.works))
        ? specialEduData.works
        : [];
      const found = works.find((w) => w && (w.id === firstKey || String(w.no) === String(firstKey)));
      const firstLabel = (found && typeof found.label === "string" && found.label.trim())
        ? found.label.trim()
        : (typeof firstKey === "string" && !firstKey.startsWith("w") ? firstKey.trim() : "");

      if (firstLabel) {
        const extra = specialWorks.length > 1 ? ` 외 ${specialWorks.length - 1}` : "";
        eduLabel = `특별교육(${firstLabel}${extra})`;
      } else {
        eduLabel = "특별교육";
      }
    }
  }

  // 4. 같은 날짜(date) 세션이 2개 이상이면 배열 순서대로 회차 번호 부여
  let roundSuffix = "";
  const sessionsList = Array.isArray(allSessions) ? allSessions : (Array.isArray(appState.sessions) ? appState.sessions : []);
  const sameDay = sessionsList.filter((s) => s && typeof s.date === "string" && s.date.trim() === rawDate);

  if (sameDay.length >= 2) {
    let idx = sameDay.findIndex((s) => {
      if (s === session) return true;
      if (s.id && session.id && s.id === session.id) return true;
      return false;
    });
    if (idx === -1) {
      idx = sameDay.length;
    }
    roundSuffix = ` · ${idx + 1}회차`;
  }

  return `${rawDate} ${eduLabel}${roundSuffix}`;
}

function updateSessionNamePlaceholder(session) {
  const nameInput = document.getElementById("gapji-sessionName");
  if (!nameInput) return;
  const s = session || getCurrentSession();
  const autoName = getSessionDisplayName({ ...s, name: "" }, appState.sessions);
  nameInput.placeholder = `비우면 자동 이름 (예: ${autoName})`;
}

// 기본 세션 팩토리
function createDefaultSession() {
  const id = `session_${Date.now()}`;
  return {
    id: id,
    name: "", // NW-26: 빈 문자열이면 자동 이름 (날짜·교육종류·회차 기반)
    category: "안전",
    eduType: "newhire",
    specialWorks: [],
    date: new Date().toISOString().slice(0, 10),
    place: appState.settings.defaultPlace || "안전교육장",
    headcount: 6,
    timeText: "2시간(08:00~10:00)",
    msdsTimeText: "1시간(10:00~11:00)",
    includeMsds: true,
    includeCommonEdu: true,
    showExtra: true,
    contractorSpecial: false,
    attendeeIds: [],
    includeRoster: false,
    rosterExtraBlank: 0,
    workerClass: "daily",
    regularClass: "other",
    shortTermWork: false,
    skipEduHoursCheck: false,
    photos: ["", ""],
    extraNote: legalTexts.newhire?.defaultExtra || NEWHIRE_DEFAULT_EXTRA,
    selectedAttaches: [],
    attachOverlays: [],
    lessonSelected: [],
    evidence: {
      enabled: false,
      perPage: 4,
      items: []
    }
  };
}

// ==========================================================================
// 초기화 및 데이터 로드
// ==========================================================================
async function initApp() {
  try {
    initTabs();
    initScaleControls();
    initContentZoomControls();
    initThemeToggle(); // NW-27: 현대적 UI 테마 및 다크 모드 토글러 초기화
    initColumnResizers();
    initPhotoSlotEvents();
    initStampEvents();
    initSessionToolbarEvents();
    initFormChangeEvents();
    initAttachTabEvents();
    initEvidenceTabEvents();
    initLessonsTabEvents();
    initPreflightEvents();
    initBackupEvents();
    initSessionPackageEvents();
    initWorkersAndRosterEvents();
    initEduHoursEvents();
    initMsdsPresetsEvents();
    initGapjiCollapsibleCards();

    const settingsForm = document.getElementById("settings-form");
    if (settingsForm) settingsForm.addEventListener("submit", handleSaveSettings);

    // 법정 문구 로드
    await loadLegalTexts();

    // 첨부 자산 인덱스 로드 (첨부 7종 메타데이터 로드)
    await loadAttachIndex();

    // 상태 로드
    await loadAndApplyState();

    window.appInitialized = true;
    window.dispatchEvent(new CustomEvent("app-initialized"));
  } catch (err) {
    console.error("[initApp 에러]:", err);
    setStatus("초기화 오류", true);
  }
}

// 법적 문구 및 특별교육 JSON 로드
async function loadLegalTexts() {
  try {
    const res = await fetch("data/legal_texts.json");
    if (!res.ok) throw new Error("legal_texts.json 로드 실패");
    legalTexts = await res.json();
  } catch (err) {
    console.error("legal_texts.json 로드 에러:", err);
  }

  try {
    const resSp = await fetch("data/special_edu.json");
    if (!resSp.ok) throw new Error("special_edu.json 로드 실패");
    specialEduData = await resSp.json();
  } catch (err) {
    console.error("special_edu.json 로드 에러:", err);
  }

  try {
    const resHours = await fetch("data/edu_hours.json");
    if (!resHours.ok) throw new Error("edu_hours.json 로드 실패");
    eduHoursData = await resHours.json();
  } catch (err) {
    eduHoursData = null;
    console.warn("[NW-43] edu_hours.json 로드 실패 (점검 기능 비활성):", err);
  }

  try {
    const resPresets = await fetch("data/msds_presets.json");
    if (!resPresets.ok) throw new Error("msds_presets.json 로드 실패");
    msdsPresetsData = await resPresets.json();
  } catch (err) {
    msdsPresetsData = null;
    console.warn("[NW-45] msds_presets.json 로드 실패 (프리셋 숨김):", err);
  }
  renderMsdsPresetChips();

  renderSpecialWorksCheckboxList();
  initSpecialWorksControls();
}

// 특별교육 검색 및 옵션 컨트롤 이벤트 초기화
let specialWorksControlsInitialized = false;
function initSpecialWorksControls() {
  if (specialWorksControlsInitialized) return;
  specialWorksControlsInitialized = true;

  const searchInput = document.getElementById("special-works-search");
  if (searchInput) {
    searchInput.addEventListener("input", () => {
      filterSpecialWorksList(searchInput.value.trim().toLowerCase());
    });
  }

  const commonEduChk = document.getElementById("gapji-include-common-edu");
  if (commonEduChk) {
    commonEduChk.addEventListener("change", () => {
      const current = getCurrentSession();
      current.includeCommonEdu = commonEduChk.checked;
      updateLegalTextPreviewBox(current); // NW-11: 공통 교육 체크 변경 시 법정 교육내용 박스 즉시 갱신
      onSessionDataChanged();
    });
  }

  const contractorSpecialChk = document.getElementById("gapji-contractorSpecial");
  if (contractorSpecialChk) {
    contractorSpecialChk.addEventListener("change", () => {
      const current = getCurrentSession();
      current.contractorSpecial = contractorSpecialChk.checked;
      onSessionDataChanged();
    });
  }
}

// 검색 필터링 로직
function filterSpecialWorksList(keyword) {
  const items = document.querySelectorAll(".special-work-item");
  const priorityGroup = document.getElementById("special-group-priority");
  const otherGroup = document.getElementById("special-group-other");

  let priorityVisible = 0;
  let otherVisible = 0;

  items.forEach((item) => {
    const text = (item.getAttribute("data-search") || "").toLowerCase();
    const match = !keyword || text.includes(keyword);
    item.style.display = match ? "flex" : "none";

    const isPriority = item.getAttribute("data-is-priority") === "true";
    if (match) {
      if (isPriority) priorityVisible++;
      else otherVisible++;
    }
  });

  if (priorityGroup) {
    priorityGroup.style.display = (priorityVisible > 0 || !keyword) ? "block" : "none";
  }
  if (otherGroup) {
    otherGroup.style.display = (otherVisible > 0 || !keyword) ? "block" : "none";
  }
}

// 특별교육 작업 체크박스 동적 렌더링 (40종: 현장 주요 25종 + 그 외 15종)
function renderSpecialWorksCheckboxList() {
  const container = document.getElementById("special-works-list");
  if (!container || !specialEduData || !Array.isArray(specialEduData.works)) return;

  container.innerHTML = "";

  const priorityNos = specialEduData.priority_job_nos || [];
  const works = specialEduData.works;

  // 1. 현장 주요 작업 (25종: 참고표 순서 유지)
  const priorityWorks = [];
  priorityNos.forEach((no) => {
    const found = works.find((w) => w.no === no);
    if (found) priorityWorks.push(found);
  });

  // 2. 그 외 작업 (15종: 번호순)
  const otherWorks = works.filter((w) => !priorityNos.includes(w.no));
  otherWorks.sort((a, b) => a.no - b.no);

  // 현장 주요 작업 섹션
  if (priorityWorks.length > 0) {
    const pGroup = document.createElement("div");
    pGroup.id = "special-group-priority";
    const pTitle = document.createElement("div");
    pTitle.className = "special-works-group-title";
    pTitle.textContent = `📌 현장 주요 작업 (${priorityWorks.length}종)`;
    pGroup.appendChild(pTitle);

    const pGrid = document.createElement("div");
    pGrid.className = "checkbox-grid";
    priorityWorks.forEach((w) => {
      pGrid.appendChild(createWorkCheckboxItem(w, true));
    });
    pGroup.appendChild(pGrid);
    container.appendChild(pGroup);
  }

  // 그 외 작업 섹션
  if (otherWorks.length > 0) {
    const oGroup = document.createElement("div");
    oGroup.id = "special-group-other";
    const oTitle = document.createElement("div");
    oTitle.className = "special-works-group-title";
    oTitle.textContent = `기타 위험작업 (${otherWorks.length}종)`;
    oGroup.appendChild(oTitle);

    const oGrid = document.createElement("div");
    oGrid.className = "checkbox-grid";
    otherWorks.forEach((w) => {
      oGrid.appendChild(createWorkCheckboxItem(w, false));
    });
    oGroup.appendChild(oGrid);
    container.appendChild(oGroup);
  }
}

// 개별 작업 체크박스 아이템 생성 헬퍼
function createWorkCheckboxItem(work, isPriority) {
  const wrapper = document.createElement("label");
  wrapper.className = "special-work-item";
  wrapper.setAttribute("data-work-id", work.id);
  wrapper.setAttribute("data-work-no", String(work.no));
  wrapper.setAttribute("data-is-priority", String(isPriority));
  wrapper.setAttribute("data-search", `${work.no} ${work.label} ${work.sheet || ""}`);

  const chk = document.createElement("input");
  chk.type = "checkbox";
  chk.name = "special-work";
  chk.value = work.id;

  const labelSpan = document.createElement("span");
  labelSpan.textContent = `${work.no}. ${work.label}`;

  wrapper.appendChild(chk);
  wrapper.appendChild(labelSpan);

  if (work.status !== "확정") {
    const unconf = document.createElement("span");
    unconf.className = "badge-unconfirmed";
    unconf.textContent = "미확정";
    wrapper.appendChild(unconf);
  }

  chk.addEventListener("change", () => {
    const current = getCurrentSession();
    if (!current.specialWorks) current.specialWorks = [];

    if (chk.checked) {
      if (!current.specialWorks.includes(work.id)) {
        current.specialWorks.push(work.id);
      }
      // 기타 교육내용(손다침 예방 등) 초기 제안 문구 자동 설정 (빈 값 또는 기본값 상태일 때만)
      if (work.etc && work.etc.length > 0) {
        const extraNoteInput = document.getElementById("gapji-extraNote");
        const nhDefault = (legalTexts.newhire?.defaultExtra || NEWHIRE_DEFAULT_EXTRA).trim();
        const trimmedExtra = (current.extraNote || "").trim();
        if (extraNoteInput && (!trimmedExtra || trimmedExtra.includes("현장 여건에 맞게") || trimmedExtra === nhDefault || trimmedExtra === NEWHIRE_DEFAULT_EXTRA.trim())) {
          const suggested = work.etc.join("\n");
          current.extraNote = suggested;
          extraNoteInput.value = suggested;
        }
      }
    } else {
      current.specialWorks = current.specialWorks.filter((id) => id !== work.id && id !== String(work.no));
    }

    updateSpecialWorksStatusUI(current);
    updateLegalTextPreviewBox(current); // NW-11: 특별교육 작업 체크/해제 시 법정 교육내용 박스 즉시 갱신
    updateSessionNamePlaceholder(current); // NW-26: 특별교육 작업 선택 변경 시 회차 이름 placeholder 및 목록 갱신
    updateSessionSelectOptions();
    onSessionDataChanged();
  });

  return wrapper;
}

// 특별교육 미확정 경고 및 뱃지 UI 갱신 (입력 패널 영역)
function updateSpecialWorksStatusUI(session) {
  const selectedIds = session.specialWorks || [];
  const countBadge = document.getElementById("selected-works-count");
  if (countBadge) {
    if (selectedIds.length > 0) {
      countBadge.style.display = "inline-block";
      countBadge.textContent = `선택됨: ${selectedIds.length}개`;
    } else {
      countBadge.style.display = "none";
    }
  }

  const warningBanner = document.getElementById("special-works-warning");
  if (warningBanner && specialEduData && Array.isArray(specialEduData.works)) {
    const hasUnconfirmed = selectedIds.some((wid) => {
      const found = specialEduData.works.find((w) => w.id === wid || String(w.no) === String(wid));
      return found && found.status !== "확정";
    });
    warningBanner.style.display = hasUnconfirmed ? "block" : "none";
  }

  // NW-10: 교안 첨부 UI 갱신
  updateSessionLessonAttachUI(session);
}

// NW-10: 세션에서 선택된 특별교육 공종 번호 목록 추출
function getSelectedWorkNos(session) {
  if (!session || session.eduType !== "special" || !Array.isArray(session.specialWorks)) return [];
  return session.specialWorks.map((w) => {
    if (typeof w === "number") return w;
    const n = parseInt(String(w).replace(/\D/g, ""), 10);
    return isNaN(n) ? null : n;
  }).filter((n) => n !== null);
}

// NW-10: 세션의 선택 공종에 연결된 교안 목록 반환
function getConnectedLessonsForSession(session) {
  if (!session || session.eduType !== "special") return [];
  const workNos = getSelectedWorkNos(session);
  if (workNos.length === 0) return [];
  const allLessons = appState.lessons || [];
  return allLessons.filter((l) => {
    if (!Array.isArray(l.works) || l.works.length === 0) return false;
    return l.works.some((wno) => workNos.includes(Number(wno)));
  });
}

// NW-10: 세션 폼 내 교안 첨부 선택 영역 갱신
function updateSessionLessonAttachUI(session) {
  const container = document.getElementById("section-lesson-attach");
  const listEl = document.getElementById("session-lesson-list");
  if (!container || !listEl) return;

  const connectedLessons = getConnectedLessonsForSession(session);
  if (connectedLessons.length === 0) {
    container.style.display = "none";
    listEl.innerHTML = "";
    // 연결이 사라진 교안은 session.lessonSelected에서 자동 제거
    if (Array.isArray(session.lessonSelected) && session.lessonSelected.length > 0) {
      session.lessonSelected = [];
      onSessionDataChanged();
    }
    return;
  }

  container.style.display = "block";
  listEl.innerHTML = "";

  if (!Array.isArray(session.lessonSelected)) {
    session.lessonSelected = [];
  }
  // 유효한 연결 교안만 필터링
  const validIds = connectedLessons.map((l) => l.id);
  session.lessonSelected = session.lessonSelected.filter((id) => validIds.includes(id));

  connectedLessons.forEach((lesson) => {
    const totalP = (lesson.pages || []).length;
    const incP = (lesson.pages || []).filter((p) => p.include).length;
    const isChecked = session.lessonSelected.includes(lesson.id);

    const label = document.createElement("label");
    label.className = "session-lesson-item";
    label.style.display = "flex";
    label.style.alignItems = "center";
    label.style.gap = "8px";
    label.style.cursor = "pointer";
    label.innerHTML = `
      <input type="checkbox" class="check-session-lesson" data-lesson-id="${escapeHtml(lesson.id)}" ${isChecked ? "checked" : ""}>
      <strong>${escapeHtml(lesson.title)}</strong>
      <span style="color: #64748b; font-size: 11px;">(총 ${totalP}쪽 중 출력 ${incP}쪽)</span>
    `;

    const chk = label.querySelector(".check-session-lesson");
    chk.addEventListener("change", () => {
      const current = getCurrentSession();
      if (!Array.isArray(current.lessonSelected)) current.lessonSelected = [];
      if (chk.checked) {
        if (!current.lessonSelected.includes(lesson.id)) {
          current.lessonSelected.push(lesson.id);
        }
      } else {
        current.lessonSelected = current.lessonSelected.filter((id) => id !== lesson.id);
      }
      onSessionDataChanged();
    });

    listEl.appendChild(label);
  });
}

// 상태 로드 및 전체 UI 동기화
async function loadAndApplyState() {
  try {
    const rawJson = await tauriInvoke("load_state");
    if (rawJson) {
      const parsed = JSON.parse(rawJson);
      if (parsed.settings) Object.assign(appState.settings, parsed.settings);
      if (parsed.stamps) Object.assign(appState.stamps, parsed.stamps);
      if (Array.isArray(parsed.sessions) && parsed.sessions.length > 0) {
        appState.sessions = parsed.sessions;
      }
      appState.sessions.forEach((s) => {
        if (!Array.isArray(s.selectedAttaches)) s.selectedAttaches = [];
        if (!Array.isArray(s.attachOverlays)) s.attachOverlays = [];
        if (!s.evidence) {
          s.evidence = { enabled: false, perPage: 4, items: [] };
        }
        if (!Array.isArray(s.evidence.items)) s.evidence.items = [];
        if (!s.evidence.perPage) s.evidence.perPage = 4;
        // NW-8 & NW-9: 구버전 프레임 기준 quad 무효화 및 sx, sy 비율 기본값
        s.evidence.items.forEach((it) => {
          if (it.srcFile && it.quad) {
            delete it.quad;
          }
          it.sx = Math.max(0.5, Math.min(2.0, (typeof it.sx === "number") ? it.sx : 1.0));
          it.sy = Math.max(0.5, Math.min(2.0, (typeof it.sy === "number") ? it.sy : 1.0));
        });

        // NW-10: 세션별 교안 선택 배열 보정
        if (!Array.isArray(s.lessonSelected)) {
          s.lessonSelected = [];
        }

        // NW-37: [기타 현장 추가] 출력 여부 기본값 보정
        if (typeof s.showExtra !== "boolean") {
          s.showExtra = true;
        }
        // NW-47: 구버전 입력 안내 문구가 extraNote 에 저장된 경우 빈 문자열로 정리
        if (typeof s.extraNote === "string" && s.extraNote.trim() === LEGACY_EXTRA_GUIDE_TEXT) {
          s.extraNote = "";
        }
        // NW-39: 특수형태근로종사자 특별교육 표시 옵션 기본값 보정
        if (typeof s.contractorSpecial !== "boolean") {
          s.contractorSpecial = false;
        }

        // NW-26: 구버전 기본 세션 이름("새 안전교육 회차")은 빈 문자열("")로 정규화하여 자동 이름 적용
        if (s.name === "새 안전교육 회차") {
          s.name = "";
        } else if (typeof s.name === "string") {
          s.name = s.name.trim().slice(0, 60);
        } else {
          s.name = "";
        }
      });

      // NW-10: 전역 교안 자료함 보정
      if (Array.isArray(parsed.lessons)) {
        appState.lessons = parsed.lessons;
      } else {
        appState.lessons = [];
      }
      appState.lessons.forEach((l) => {
        if (!l.id) l.id = `lesson_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        if (!l.title) l.title = "무제 교안";
        if (!Array.isArray(l.works)) l.works = [];
        if (!Array.isArray(l.pages)) l.pages = [];
        l.pages.forEach((p) => {
          if (typeof p.include !== "boolean") p.include = true;
        });
        if (!l.addedAt) l.addedAt = new Date().toISOString();
      });

      // 존재하지 않는 교안 id 정리
      appState.sessions.forEach((s) => {
        s.lessonSelected = (s.lessonSelected || []).filter((lid) => appState.lessons.some((l) => l.id === lid));
        // NW-42: 세션별 참석자 명단 필드 보정
        s.attendeeIds = Array.isArray(s.attendeeIds)
          ? s.attendeeIds.filter((id) => typeof id === "string" && validWorkerIds.has(id)).slice(0, 500)
          : [];
        if (typeof s.includeRoster !== "boolean") s.includeRoster = false;
        s.rosterExtraBlank = (Number.isInteger(s.rosterExtraBlank) && s.rosterExtraBlank >= 0 && s.rosterExtraBlank <= 30)
          ? s.rosterExtraBlank
          : 0;
        // NW-43/NW-50: 교육시간 대상 구분/단기·간헐 작업 보정
        if (!["daily", "short", "other"].includes(s.workerClass)) s.workerClass = "daily";
        if (!["other", "office", "sales"].includes(s.regularClass)) s.regularClass = "other";
        if (typeof s.shortTermWork !== "boolean") s.shortTermWork = false;
        if (typeof s.skipEduHoursCheck !== "boolean") s.skipEduHoursCheck = false;
      });

      // NW-32: 사용자 추가 첨부 서식 및 숨김 내장 서식 보정
      if (Array.isArray(parsed.customAttaches)) {
        appState.customAttaches = parsed.customAttaches
          .filter((a) => a && typeof a === "object" && Number.isInteger(a.id) && a.id >= 1001 && typeof a.file === "string" && a.file)
          .map((a) => {
            const entry = {
              id: a.id,
              file: a.file,
              title: typeof a.title === "string" && a.title.trim() ? a.title.trim().slice(0, 60) : `추가 서식 ${a.id}`
            };
            if (typeof a.group === "string" && a.group.trim()) {
              entry.group = a.group.trim();
            }
            return entry;
          });
      } else {
        appState.customAttaches = [];
      }
      if (Array.isArray(parsed.hiddenAttachIds)) {
        appState.hiddenAttachIds = Array.from(new Set(parsed.hiddenAttachIds.filter((id) => Number.isInteger(id) && id >= 1 && id < 1001)));
      } else {
        appState.hiddenAttachIds = [];
      }
      const nextOverrides = {};
      if (parsed.attachOverrides && typeof parsed.attachOverrides === "object" && !Array.isArray(parsed.attachOverrides)) {
        for (const [k, v] of Object.entries(parsed.attachOverrides)) {
          const numId = parseInt(k, 10);
          if (String(numId) === k && numId >= 1 && numId < 1001 && typeof v === "string" && v.trim()) {
            nextOverrides[String(numId)] = v.trim();
          }
        }
      }
      appState.attachOverrides = nextOverrides;
      const maxCustomId = appState.customAttaches.reduce((mx, a) => Math.max(mx, a.id), 1000);
      const parsedNextId = Number.isInteger(parsed.nextCustomAttachId) ? parsed.nextCustomAttachId : 1001;
      appState.nextCustomAttachId = Math.max(maxCustomId + 1, parsedNextId, 1001);
      if (typeof rebuildAttachList === "function") {
        rebuildAttachList();
      }

      // NW-42: 근로자 명단 보정 (최대 500명)
      if (Array.isArray(parsed.workers)) {
        const seenIds = new Set();
        appState.workers = parsed.workers
          .map((w) => normalizeWorkerEntry(w))
          .filter((w) => {
            if (!w || seenIds.has(w.id)) return false;
            seenIds.add(w.id);
            return true;
          })
          .slice(0, 500);
      } else {
        appState.workers = [];
      }
      const validWorkerIds = new Set(appState.workers.map((w) => w.id));

      // NW-34: 첨부 배치 프리셋 보정 (최대 20개)
      if (Array.isArray(parsed.attachLayoutPresets)) {
        appState.attachLayoutPresets = parsed.attachLayoutPresets
          .filter((p) => p && typeof p === "object" && typeof p.id === "string" && p.id)
          .slice(0, 20)
          .map((p) => ({
            id: p.id,
            name: typeof p.name === "string" && p.name.trim() ? p.name.trim().slice(0, 60) : "무제 배치",
            createdAt: typeof p.createdAt === "string" ? p.createdAt : new Date().toISOString(),
            overlays: Array.isArray(p.overlays) ? p.overlays : [],
            selectedAttaches: Array.isArray(p.selectedAttaches) ? p.selectedAttaches.filter((id) => Number.isInteger(id)) : null,
            isDefault: p.isDefault === true
          }));
      } else {
        appState.attachLayoutPresets = [];
      }

      // NW-56: MSDS 사용자 프리셋 보정 (최대 20개)
      appState.msdsUserPresets = normalizeMsdsUserPresets(parsed.msdsUserPresets);
      if (typeof renderMsdsPresetChips === "function") renderMsdsPresetChips();

      if (parsed.currentSessionId) {
        appState.currentSessionId = parsed.currentSessionId;
      }

      // NW-17: 백업 설정값 보정
      if (typeof appState.settings.backupDir !== "string") appState.settings.backupDir = "";
      if (typeof appState.settings.autoBackup !== "boolean") appState.settings.autoBackup = true;
      if (typeof appState.settings.lastBackupAt !== "string") appState.settings.lastBackupAt = "";

      // NW-21: 컬럼 너비 설정값 보정
      if (!appState.settings.colWidths || typeof appState.settings.colWidths !== "object") {
        appState.settings.colWidths = {};
      }
    }

    // 설정 화면 반영
    document.getElementById("setting-siteName").value = appState.settings.siteName || "";
    document.getElementById("setting-contractor").value = appState.settings.contractor || "";
    document.getElementById("setting-educator").value = appState.settings.educator || "";
    document.getElementById("setting-defaultPlace").value = appState.settings.defaultPlace || "";

    // NW-17: 백업 설정 폼 반영 및 목록 렌더링
    const backupDirEl = document.getElementById("setting-backupDir");
    if (backupDirEl) backupDirEl.value = appState.settings.backupDir || "";
    const autoBackupEl = document.getElementById("check-auto-backup");
    if (autoBackupEl) autoBackupEl.checked = appState.settings.autoBackup !== false;
    updateLastBackupLabel();
    renderBackupListUI();

    // NW-27: 테마 복원
    if (appState.settings?.theme) {
      applyTheme(appState.settings.theme, false);
    }

    // NW-42: 설정 탭 근로자 명단 렌더링
    renderWorkersSettingsUI();

    // NW-49: 갑지 카드 접기 상태 복원
    normalizeGapjiCollapsedSettings();
    applyGapjiCollapsedState();

    // NW-15: 가운데 화면 배율 복원
    const savedZoom = appState.settings?.contentZoom;
    setContentZoom(typeof savedZoom === "number" ? savedZoom : 1.0, false);

    // NW-21: 컬럼 너비 복원
    applyColumnWidths();

    // 결재 도장 이미지 복원
    await restoreStampPreviews();

    // 세션 셀렉트 박스 갱신 및 현재 세션 폼 반영
    updateSessionSelectOptions();
    applyCurrentSessionToForm();
    await renderAllPreviews();

    setStatus("준비됨 (상태 로드 완료)");

    // NW-17: 24시간 초과 시 자동 백업 1회 비동기 트리거
    checkAndRunAutoBackup();
  } catch (err) {
    console.error("상태 로드 중 오류 발생:", err);
    setStatus("상태 로드 오류", true);
  }
}

// ==========================================================================
// 세션 폼 연동 및 변경 감지
// ==========================================================================
function updateSessionSelectOptions() {
  const select = document.getElementById("session-select");
  if (!select) return;

  const currentVal = appState.currentSessionId || select.value;
  select.innerHTML = "";
  appState.sessions.forEach((s) => {
    const opt = document.createElement("option");
    opt.value = s.id;
    const baseLabel = getSessionDisplayName(s, appState.sessions);
    opt.textContent = (s.skipEduHoursCheck === true) ? `${baseLabel} · 점검 꺼짐` : baseLabel;
    if (s.id === currentVal) opt.selected = true;
    select.appendChild(opt);
  });
  if (currentVal) select.value = currentVal;
}

// ==========================================================================
// NW-18: 최근 입력값 자동완성 (datalist 동적 갱신)
// ==========================================================================
function refreshRecentValueLists() {
  const fields = [
    { field: "place", listId: "dl-gapji-place", defaultVal: appState.settings?.defaultPlace },
    { field: "educator", listId: "dl-gapji-educator", defaultVal: appState.settings?.educator },
    { field: "timeText", listId: "dl-gapji-timeText", defaultVal: "2시간(08:00~10:00)" },
    { field: "msdsTimeText", listId: "dl-gapji-msdsTimeText", defaultVal: "1시간(10:00~11:00)" },
    { field: "contractor", listId: "dl-gapji-contractor", defaultVal: appState.settings?.contractor },
    { field: "siteName", listId: "dl-gapji-siteName", defaultVal: appState.settings?.siteName }
  ];

  const sessions = Array.isArray(appState.sessions) ? appState.sessions : [];
  // 최근 세션 값이 먼저 오도록 역순 복사
  const reversedSessions = [...sessions].reverse();

  fields.forEach(({ field, listId, defaultVal }) => {
    const datalist = document.getElementById(listId);
    if (!datalist) return;

    const seen = new Set();
    const resultValues = [];

    // 1. 최근 세션 순서대로 값 수집 (중복 제거 및 trim)
    reversedSessions.forEach((s) => {
      const val = s && s[field];
      if (typeof val === "string") {
        const trimmed = val.trim();
        if (trimmed && !seen.has(trimmed)) {
          seen.add(trimmed);
          resultValues.push(trimmed);
        }
      }
    });

    // 2. 설정 기본값 후보 추가
    if (typeof defaultVal === "string") {
      const defTrimmed = defaultVal.trim();
      if (defTrimmed && !seen.has(defTrimmed)) {
        seen.add(defTrimmed);
        resultValues.push(defTrimmed);
      }
    }

    // 3. 최대 10개 제한 및 DOM 갱신 (textContent/value 속성으로 안전하게 생성)
    datalist.innerHTML = "";
    resultValues.slice(0, 10).forEach((val) => {
      const opt = document.createElement("option");
      opt.value = val;
      datalist.appendChild(opt);
    });
  });
}

function applyCurrentSessionToForm() {
  const session = getCurrentSession();

  // 교육종류
  const typeRadios = document.querySelectorAll('input[name="gapji-eduType"]');
  typeRadios.forEach((r) => {
    r.checked = (r.value === session.eduType);
  });

  // 특별교육 작업 표시/숨김 및 체크 상태
  const specialBox = document.getElementById("special-works-container");
  if (specialBox) {
    specialBox.style.display = (session.eduType === "special") ? "block" : "none";
  }

  const specialCheckboxes = document.querySelectorAll('input[name="special-work"]');
  specialCheckboxes.forEach((chk) => {
    chk.checked = Array.isArray(session.specialWorks) && (
      session.specialWorks.includes(chk.value) ||
      session.specialWorks.includes(chk.value.replace(/^w0?/, ""))
    );
  });

  // 공통 법적 교육내용 포함 체크 여부
  const commonEduChk = document.getElementById("gapji-include-common-edu");
  if (commonEduChk) {
    commonEduChk.checked = (session.includeCommonEdu !== false);
  }
  const contractorSpecialChk = document.getElementById("gapji-contractorSpecial");
  if (contractorSpecialChk) {
    contractorSpecialChk.checked = (session.contractorSpecial === true);
  }

  // 특별교육 경고 및 뱃지 갱신
  updateSpecialWorksStatusUI(session);

  // MSDS 함께 출력 여부
  const msdsChk = document.getElementById("gapji-include-msds");
  if (msdsChk) msdsChk.checked = (session.includeMsds !== false);

  const msdsTimeGroup = document.getElementById("msds-time-group");
  if (msdsTimeGroup) {
    msdsTimeGroup.style.display = (session.includeMsds !== false) ? "flex" : "none";
  }
  const msdsExtraGroup = document.getElementById("msds-extra-group");
  if (msdsExtraGroup) {
    msdsExtraGroup.style.display = (session.includeMsds !== false) ? "block" : "none";
  }
  const msdsExtraInput = document.getElementById("gapji-msdsExtra");
  if (msdsExtraInput) {
    msdsExtraInput.value = (typeof session.msdsExtra === "string") ? session.msdsExtra : (legalTexts.msds?.extra || "");
  }

  // 기본 정보
  // NW-26: 세션 이름 및 placeholder 갱신
  const sessionNameInput = document.getElementById("gapji-sessionName");
  if (sessionNameInput) {
    sessionNameInput.value = session.name || "";
    updateSessionNamePlaceholder(session);
  }
  document.getElementById("gapji-siteName").value = session.siteName || appState.settings.siteName;
  document.getElementById("gapji-place").value = session.place || appState.settings.defaultPlace;
  document.getElementById("gapji-date").value = session.date || "";
  document.getElementById("gapji-date-text").textContent = formatDateKorean(session.date);
  document.getElementById("gapji-educator").value = session.educator || appState.settings.educator;
  document.getElementById("gapji-headcount").value = session.headcount || 6;
  document.getElementById("gapji-timeText").value = session.timeText || "2시간(08:00~10:00)";
  document.getElementById("gapji-msdsTimeText").value = session.msdsTimeText || "1시간(10:00~11:00)";
  document.getElementById("gapji-contractor").value = session.contractor || appState.settings.contractor;
  const showExtraChk = document.getElementById("gapji-showExtra");
  const extraNoteEl = document.getElementById("gapji-extraNote");
  const isShowExtra = session.showExtra !== false;
  if (showExtraChk) showExtraChk.checked = isShowExtra;
  if (extraNoteEl) {
    extraNoteEl.value = session.extraNote || "";
    extraNoteEl.disabled = !isShowExtra;
  }

  // 법정 문구 안내 갱신
  updateLegalTextPreviewBox(session);

  // 사진 슬롯 갱신
  restorePhotoSlotsUI(session);

  // 첨부 7종 카드 체크 상태 및 에디터 캔버스 갱신
  renderAttachCardsList();
  renderAttachEditor();

  // 증빙 사진 탭 갱신 (NW-6)
  renderEvidenceTab();

  // NW-16: 인쇄 전 점검 배지 갱신
  updatePreflightBadge();

  // NW-18: 최근 입력값 자동완성 datalist 동적 갱신
  refreshRecentValueLists();

  // NW-42: 회차별 참석자 명단 UI 동기화
  renderGapjiRosterSelector(session);

  // NW-43: 교육시간 법정 기준 도우미 동기화
  updateEduHoursHelperUI(session);

  // NW-45: MSDS 공종 프리셋 칩 및 3줄 가드 동기화
  syncMsdsPresetChipsFromTextarea();
  updateMsdsLineGuard();

  // NW-49: 접힌 카드 한 줄 요약 갱신
  updateGapjiCardSummaries(session);
}

function updateLegalTextPreviewBox(session) {
  const box = document.getElementById("legal-text-preview");
  if (!box) return;

  if (session.eduType === "newhire" || session.eduType === "workchange") {
    const nh = legalTexts.newhire;
    box.innerHTML = `
      <div class="legal-blue">
        <strong>${escapeHtml(nh.title || "[법적 필수 교육내용]")}</strong><br>
        ${(nh.items || []).map((it) => `○ ${escapeHtml(it)}`).join("<br>")}
      </div>
    `;
  } else if (session.eduType === "regular") {
    const rg = legalTexts.regular || {};
    box.innerHTML = `
      <div class="legal-blue">
        <strong>${escapeHtml(rg.title || "[법적 필수 교육내용]")}</strong><br>
        ${(rg.items || []).map((it) => `○ ${escapeHtml(it)}`).join("<br>")}
      </div>
    `;
  } else if (session.eduType === "contractor") {
    const ct = legalTexts.contractor || {};
    const introHtml = ct.intro ? `<div style="margin: 2px 0 4px; font-size: 0.92em; color: #334155;">${escapeHtml(ct.intro)}</div>` : "";
    box.innerHTML = `
      <div class="legal-blue">
        <strong>${escapeHtml(ct.title || "[법적 필수 교육내용]")}</strong><br>
        ${introHtml}
        ${(ct.items || []).map((it) => `○ ${escapeHtml(it)}`).join("<br>")}
      </div>
    `;
  } else if (session.eduType === "supervisor") {
    const sv = legalTexts.supervisor || {};
    box.innerHTML = `
      <div class="legal-blue">
        <strong>${escapeHtml(sv.title || "[법적 필수 교육내용]")}</strong><br>
        ${(sv.items || []).map((it) => `○ ${escapeHtml(it)}`).join("<br>")}
      </div>
    `;
  } else if (session.eduType === "special") {
    const sp = legalTexts.special || {};
    const selectedKeys = session.specialWorks || [];
    if (selectedKeys.length === 0) {
      box.innerHTML = `<span class="empty-hint">작업을 선택하면 해당 법정 교육내용이 표시됩니다. (현재 선택된 작업 없음)</span>`;
    } else {
      let html = `<div class="legal-blue"><strong>${escapeHtml(sp.title || "[법적 필수 교육내용]")}</strong><br>`;
      selectedKeys.forEach((k) => {
        const w = (specialEduData.works || []).find((x) => x.id === k || String(x.no) === String(k));
        if (w) {
          html += `<b>[${escapeHtml(w.label)}]</b><br>`;
          if (w.status !== "확정") {
            html += `<span class="badge-warning">문구확정대기: ${escapeHtml(w.note || "원본 확인 필요")}</span><br>`;
          } else if (w.items && w.items.length > 0) {
            html += w.items.map((it) => `○ ${escapeHtml(it)}`).join("<br>") + "<br>";
          }
        }
      });

      if (session.includeCommonEdu !== false && specialEduData.common && specialEduData.common.items) {
        html += `<b>${escapeHtml(specialEduData.common.title || "<공통 법적 교육내용>")}</b><br>`;
        html += specialEduData.common.items.map((it) => `○ ${escapeHtml(it)}`).join("<br>");
      }

      html += `</div>`;
      box.innerHTML = html;
    }
  }
}

// 폼 입력 변경 리스너 초기화
function initFormChangeEvents() {
  // 교육종류 라디오
  document.querySelectorAll('input[name="gapji-eduType"]').forEach((r) => {
    r.addEventListener("change", (e) => {
      const s = getCurrentSession();
      s.eduType = e.target.value;
      const specialBox = document.getElementById("special-works-container");
      if (specialBox) {
        specialBox.style.display = (s.eduType === "special") ? "block" : "none";
      }
      updateSpecialWorksStatusUI(s);
      updateLegalTextPreviewBox(s);
      updateSessionNamePlaceholder(s); // NW-26: 교육종류 변경 시 회차 이름 및 목록 갱신
      updateSessionSelectOptions();
      onSessionDataChanged();
    });
  });

  // 날짜 변경
  const dateInput = document.getElementById("gapji-date");
  if (dateInput) {
    dateInput.addEventListener("input", (e) => {
      const s = getCurrentSession();
      s.date = e.target.value;
      document.getElementById("gapji-date-text").textContent = formatDateKorean(s.date);
      updateSessionNamePlaceholder(s); // NW-26: 날짜 변경 시 회차 이름 및 목록 갱신
      updateSessionSelectOptions();
      onSessionDataChanged();
    });
  }

  // MSDS 함께 출력 체크
  const msdsChk = document.getElementById("gapji-include-msds");
  if (msdsChk) {
    msdsChk.addEventListener("change", (e) => {
      const s = getCurrentSession();
      s.includeMsds = e.target.checked;
      const msdsTimeGroup = document.getElementById("msds-time-group");
      if (msdsTimeGroup) {
        msdsTimeGroup.style.display = s.includeMsds ? "flex" : "none";
      }
      const msdsExtraGroup = document.getElementById("msds-extra-group");
      if (msdsExtraGroup) {
        msdsExtraGroup.style.display = s.includeMsds ? "block" : "none";
      }
      onSessionDataChanged();
    });
  }

  // NW-26: 세션 이름 입력 바인딩 (최대 60자, select 현재 선택 및 포커스 유지)
  const sessionNameInput = document.getElementById("gapji-sessionName");
  if (sessionNameInput) {
    sessionNameInput.addEventListener("input", (e) => {
      const s = getCurrentSession();
      s.name = e.target.value.slice(0, 60);
      updateSessionNamePlaceholder(s);
      updateSessionSelectOptions();
      onSessionDataChanged();
    });
    sessionNameInput.addEventListener("blur", (e) => {
      const s = getCurrentSession();
      if (typeof s.name === "string") {
        s.name = s.name.trim();
        e.target.value = s.name;
        updateSessionNamePlaceholder(s);
        updateSessionSelectOptions();
      }
    });
  }

  // 텍스트 필드들
  const bindInput = (id, field) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("input", (e) => {
      const s = getCurrentSession();
      s[field] = e.target.value;
      onSessionDataChanged();
    });
  };

  bindInput("gapji-siteName", "siteName");
  bindInput("gapji-place", "place");
  bindInput("gapji-educator", "educator");
  bindInput("gapji-headcount", "headcount");
  bindInput("gapji-timeText", "timeText");
  bindInput("gapji-msdsTimeText", "msdsTimeText");
  bindInput("gapji-contractor", "contractor");
  bindInput("gapji-extraNote", "extraNote");

  const showExtraChk = document.getElementById("gapji-showExtra");
  if (showExtraChk) {
    showExtraChk.addEventListener("change", (e) => {
      const s = getCurrentSession();
      s.showExtra = e.target.checked;
      const extraNoteEl = document.getElementById("gapji-extraNote");
      if (extraNoteEl) extraNoteEl.disabled = !s.showExtra;
      onSessionDataChanged();
    });
  }

  const msdsExtraInput = document.getElementById("gapji-msdsExtra");
  if (msdsExtraInput) {
    msdsExtraInput.addEventListener("input", (e) => {
      const s = getCurrentSession();
      s.msdsExtra = e.target.value.slice(0, 1000);
      syncMsdsPresetChipsFromTextarea();
      onSessionDataChanged();
    });
  }

  const btnResetMsdsExtra = document.getElementById("btn-reset-msdsExtra");
  if (btnResetMsdsExtra) {
    btnResetMsdsExtra.addEventListener("click", () => {
      const s = getCurrentSession();
      delete s.msdsExtra;
      const el = document.getElementById("gapji-msdsExtra");
      if (el) el.value = legalTexts.msds?.extra || "";
      syncMsdsPresetChipsFromTextarea();
      onSessionDataChanged();
    });
  }

  const btnClearMsdsExtra = document.getElementById("btn-clear-msdsExtra");
  if (btnClearMsdsExtra) {
    btnClearMsdsExtra.addEventListener("click", () => {
      const s = getCurrentSession();
      s.msdsExtra = "";
      const el = document.getElementById("gapji-msdsExtra");
      if (el) el.value = "";
      syncMsdsPresetChipsFromTextarea();
      onSessionDataChanged();
    });
  }
}

let saveDebounceTimer = null;
function onSessionDataChanged() {
  const currSess = getCurrentSession();
  updateEduHoursHelperUI(currSess);
  updateGapjiCardSummaries(currSess);
  renderAllPreviews();
  updatePreflightBadge();

  // 자동 저장 (500ms 디바운스)
  clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(async () => {
    try {
      await tauriInvoke("save_state", { json: JSON.stringify(appState, null, 2) });
    } catch (err) {
      console.warn("세션 자동 저장 경고:", err);
    }
  }, 500);
}

// ==========================================================================
// NW-16: 인쇄 전 점검 (빈 서류 출력 방지)
// ==========================================================================

let preflightProceedCallback = null;

function collectPreflightIssues(session) {
  if (!session) return [];
  const issues = [];

  // 1. 필수 텍스트(현장명·장소·교육실시자·교육일시·시공사·교육시간) 비어 있음 -> warn
  const siteName = (session.siteName || appState.settings?.siteName || "").trim();
  if (!siteName) {
    issues.push({ level: "warn", message: "현장명이 입력되지 않았습니다.", fieldId: "gapji-siteName", tab: "gapji" });
  }

  const place = (session.place || appState.settings?.defaultPlace || "").trim();
  if (!place) {
    issues.push({ level: "warn", message: "교육장소가 입력되지 않았습니다.", fieldId: "gapji-place", tab: "gapji" });
  }

  const educator = (session.educator || appState.settings?.educator || "").trim();
  if (!educator) {
    issues.push({ level: "warn", message: "교육실시자가 입력되지 않았습니다.", fieldId: "gapji-educator", tab: "gapji" });
  }

  const date = (session.date || "").trim();
  if (!date) {
    issues.push({ level: "warn", message: "교육일시(날짜)가 입력되지 않았습니다.", fieldId: "gapji-date", tab: "gapji" });
  }

  const contractor = (session.contractor || appState.settings?.contractor || "").trim();
  if (!contractor) {
    issues.push({ level: "warn", message: "시공사(상호)가 입력되지 않았습니다.", fieldId: "gapji-contractor", tab: "gapji" });
  }

  const timeText = (session.timeText || "").trim();
  if (!timeText) {
    issues.push({ level: "warn", message: "교육시간이 입력되지 않았습니다.", fieldId: "gapji-timeText", tab: "gapji" });
  }

  if (session.includeMsds !== false) {
    const msdsTimeText = (session.msdsTimeText || "").trim();
    if (!msdsTimeText) {
      issues.push({ level: "warn", message: "MSDS 교육시간이 입력되지 않았습니다.", fieldId: "gapji-msdsTimeText", tab: "gapji" });
    }
  }

  // 2. 참석 인원 ≤ 0 또는 비어 있음 -> warn
  const headcount = Number(session.headcount);
  if (isNaN(headcount) || headcount <= 0) {
    issues.push({ level: "warn", message: "참석 인원이 0명 이하이거나 비어 있습니다.", fieldId: "gapji-headcount", tab: "gapji" });
  }

  // NW-42: 참석자 명단 점검 경고 2건
  const validWorkerIds = new Set((appState.workers || []).map((w) => w.id));
  const selectedAttendeeCount = Array.isArray(session.attendeeIds)
    ? session.attendeeIds.filter((id) => validWorkerIds.has(id)).length
    : 0;
  const extraBlankCount = parseInt(session.rosterExtraBlank || 0, 10) || 0;
  if (session.includeRoster === true && selectedAttendeeCount === 0 && extraBlankCount === 0) {
    issues.push({ level: "warn", message: "참석자 명단 쪽 출력이 켜져 있으나 선택된 참석자와 수기 빈 줄이 모두 0입니다.", fieldId: "gapji-includeRoster", tab: "gapji" });
  }
  if (selectedAttendeeCount >= 1 && headcount !== selectedAttendeeCount) {
    issues.push({ level: "warn", message: `명단 선택 인원(${selectedAttendeeCount}명)과 참석 인원(${session.headcount}명)이 다릅니다.`, fieldId: "gapji-headcount", tab: "gapji" });
  }

  // NW-43: 법정 최소 교육시간 미달 경고 (차단 아님, 정기·관리감독자 제외)
  const eduHoursEval = evaluateEduHours(session);
  if (eduHoursEval && eduHoursEval.isShortage) {
    issues.push({
      level: "warn",
      message: `교육시간(${eduHoursEval.inputText})이 법정 최소(${eduHoursEval.minHours}시간, ${eduHoursEval.targetLabel})에 미달합니다. 대상 구분을 확인하세요.`,
      fieldId: "gapji-timeText",
      tab: "gapji"
    });
  }

  // 3. 특별교육인데 선택 작업 0개 -> warn; 선택 작업 중 status !== "확정" -> warn
  if (session.eduType === "special") {
    const specialWorks = Array.isArray(session.specialWorks) ? session.specialWorks : [];
    if (specialWorks.length === 0) {
      issues.push({ level: "warn", message: "특별교육 작업이 1개도 선택되지 않았습니다.", tab: "gapji" });
    } else {
      const worksDef = (typeof specialEduData !== "undefined" && specialEduData && Array.isArray(specialEduData.works))
        ? specialEduData.works
        : (legalTexts?.special?.works || []);
      const unconfirmedWorks = specialWorks.filter((sw) => {
        const swNo = (typeof sw === "number") ? sw : parseInt(String(sw).replace(/\D/g, ""), 10);
        const wDef = worksDef.find((w) => w.no === swNo || w.id === sw || String(w.no) === String(sw));
        return wDef && wDef.status !== "확정";
      });
      if (unconfirmedWorks.length > 0) {
        issues.push({ level: "warn", message: `선택된 작업 중 법정 문구 미확정 작업이 ${unconfirmedWorks.length}건 포함되어 있습니다.`, tab: "gapji" });
      }
    }
  }

  // 4. 관련 사진 2칸 중 비어 있는 칸 -> info("사진 N장 비어 있음")
  const photos = Array.isArray(session.photos) ? session.photos : [];
  let emptyPhotoCount = 0;
  for (let i = 0; i < 2; i++) {
    if (!photos[i] || String(photos[i]).trim() === "") {
      emptyPhotoCount++;
    }
  }
  if (emptyPhotoCount > 0) {
    issues.push({ level: "info", message: `관련 사진 ${emptyPhotoCount}장이 비어 있습니다.`, tab: "gapji" });
  }

  // 5. 결재란(담당/안전/소장) 서명·도장 오버레이가 갑지·첨부 어디에도 없음 -> info (NW-33: 글상자는 도장에서 제외)
  const stamps = appState.stamps || {};
  const hasGapjiStamp = Boolean(stamps.charge || stamps.safety || stamps.director);
  const hasAttachOverlay = Array.isArray(session.attachOverlays) && session.attachOverlays.some((o) => o && o.type !== "text" && o.imageFile);
  if (!hasGapjiStamp && !hasAttachOverlay) {
    issues.push({ level: "info", message: "결재란 도장 및 첨부 서명/도장이 등록되지 않았습니다.", tab: "settings" });
  }

  // 6. 증빙 사진 포함 체크인데 사진 0장 -> warn; 교안 선택했는데 포함 쪽 0 -> warn
  if (session.evidence && session.evidence.enabled) {
    const evItems = Array.isArray(session.evidence.items) ? session.evidence.items : [];
    if (evItems.length === 0) {
      issues.push({ level: "warn", message: "증빙 사진 출력이 켜져 있으나 등록된 사진이 0장입니다.", tab: "evidence" });
    }
  }

  if (session.eduType === "special" && Array.isArray(session.lessonSelected) && session.lessonSelected.length > 0) {
    const allLessons = appState.lessons || [];
    const selectedLessons = allLessons.filter((l) => session.lessonSelected.includes(l.id));
    let totalLessonPagesToPrint = 0;
    selectedLessons.forEach((l) => {
      const incCount = (l.pages || []).filter((p) => p.include).length;
      totalLessonPagesToPrint += incCount;
    });
    if (totalLessonPagesToPrint === 0) {
      issues.push({ level: "warn", message: "교안이 첨부 선택되었으나 인쇄에 포함된 페이지가 0쪽입니다.", tab: "lessons" });
    }
  }

  // 7. 갑지 교육내용이 최소 글자 단계에서도 넘침(special-works-overflow-warning 조건) -> warn
  const overflowBanner = document.getElementById("special-works-overflow-warning");
  if (overflowBanner && overflowBanner.style.display !== "none") {
    issues.push({ level: "warn", message: "갑지 교육내용이 최대 수납 공간을 초과했습니다 (내용 잘림 위험).", tab: "gapji" });
  }

  return issues;
}

function updatePreflightBadge() {
  const session = getCurrentSession();
  const issues = collectPreflightIssues(session);
  const warnCount = issues.filter((i) => i.level === "warn").length;

  const b1 = document.getElementById("preflight-badge-1");
  const b2 = document.getElementById("preflight-badge-2");
  [b1, b2].forEach((b) => {
    if (!b) return;
    if (warnCount > 0) {
      b.style.display = "inline-flex";
      b.textContent = `확인 ${warnCount}`;
    } else {
      b.style.display = "none";
    }
  });
}

function showPreflightModal(issues, onProceed) {
  preflightProceedCallback = onProceed;
  const modal = document.getElementById("modal-preflight-check");
  const listEl = document.getElementById("preflight-issues-list");
  if (!modal || !listEl) return;

  listEl.innerHTML = "";
  issues.forEach((issue) => {
    const li = document.createElement("li");
    li.className = `preflight-issue-item ${issue.level}`;
    const icon = issue.level === "warn" ? "⚠️" : "ℹ️";
    const hint = issue.tab ? `(클릭 시 [${issue.tab === "gapji" ? "갑지" : issue.tab === "evidence" ? "증빙" : issue.tab === "lessons" ? "교안" : "설정"}] 탭으로 이동)` : "";
    li.innerHTML = `
      <span class="preflight-issue-icon">${icon}</span>
      <div class="preflight-issue-text">
        <div>${escapeHtml(issue.message)}</div>
        ${hint ? `<div class="preflight-issue-hint">${escapeHtml(hint)}</div>` : ""}
      </div>
    `;

    li.addEventListener("click", () => {
      hidePreflightModal();
      if (issue.tab) {
        const tabBtn = document.querySelector(`.nav-tab[data-tab="${issue.tab}"]`);
        if (tabBtn) tabBtn.click();
      }
      if (issue.fieldId) {
        const field = document.getElementById(issue.fieldId);
        if (field) {
          // NW-49: 접힌 카드 안에 있는 항목이면 먼저 펼친 뒤 포커스
          const collapsedCard = field.closest(".card-collapsible.is-collapsed");
          if (collapsedCard) {
            const cKey = collapsedCard.getAttribute("data-card-key");
            if (cKey) setGapjiCardCollapsed(cKey, false);
          }
          setTimeout(() => {
            field.focus();
            field.scrollIntoView({ block: "center", behavior: "smooth" });
          }, 100);
        }
      }
    });

    listEl.appendChild(li);
  });

  modal.style.display = "flex";
}

function hidePreflightModal() {
  const modal = document.getElementById("modal-preflight-check");
  if (modal) modal.style.display = "none";
  preflightProceedCallback = null;
}

function initPreflightEvents() {
  const btnClose = document.getElementById("btn-close-preflight-modal");
  const btnCancel = document.getElementById("btn-preflight-cancel");
  const btnProceed = document.getElementById("btn-preflight-proceed");
  const modal = document.getElementById("modal-preflight-check");

  if (btnClose) btnClose.addEventListener("click", hidePreflightModal);
  if (btnCancel) btnCancel.addEventListener("click", hidePreflightModal);

  if (btnProceed) {
    btnProceed.addEventListener("click", async () => {
      const cb = preflightProceedCallback;
      hidePreflightModal();
      if (typeof cb === "function") {
        await cb();
      }
    });
  }

  if (modal) {
    modal.addEventListener("click", (e) => {
      if (e.target === modal) hidePreflightModal();
    });
  }
}

// 세션 툴바 이벤트 (새 세션, 복제, 삭제)
function initSessionToolbarEvents() {
  const sel = document.getElementById("session-select");
  if (sel) {
    sel.addEventListener("change", (e) => {
      appState.currentSessionId = e.target.value;
      applyCurrentSessionToForm();
      renderAllPreviews();
      onSessionDataChanged();
    });
  }

  const btnNew = document.getElementById("btn-new-session");
  if (btnNew) {
    btnNew.addEventListener("click", async () => {
      const newSession = createDefaultSession();
      // NW-34: 기본 배치가 지정되어 있으면 새 교육 생성 시 자동 적용 (실패해도 회차 생성 진행)
      const defPreset = (appState.attachLayoutPresets || []).find((p) => p && p.isDefault);
      if (defPreset && typeof applyLayoutPresetToSession === "function") {
        try {
          await applyLayoutPresetToSession(defPreset, newSession, "replace", true);
        } catch (err) {
          console.warn("[NW-34] 기본 배치 자동 적용 경고:", err);
        }
      }
      appState.sessions.push(newSession);
      appState.currentSessionId = newSession.id;
      updateSessionSelectOptions();
      applyCurrentSessionToForm();
      onSessionDataChanged();
      setStatus("새 교육 세션이 생성되었습니다.");
    });
  }

  // NW-41: 로컬 달력 기준 YYYY-MM-DD 날짜 이동 (+1일 / +7일)
  const shiftIsoDateLocal = (dateStr, days) => {
    if (typeof dateStr !== "string") return { ok: false, date: "" };
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
    if (!m) return { ok: false, date: "" };
    const y = parseInt(m[1], 10);
    const mon = parseInt(m[2], 10);
    const d = parseInt(m[3], 10);
    const dt = new Date(y, mon - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mon - 1 || dt.getDate() !== d) {
      return { ok: false, date: "" };
    }
    dt.setDate(dt.getDate() + days);
    const ny = dt.getFullYear();
    const nmon = String(dt.getMonth() + 1).padStart(2, "0");
    const nd = String(dt.getDate()).padStart(2, "0");
    return { ok: true, date: `${ny}-${nmon}-${nd}` };
  };

  const cloneCurrentSessionWithShift = (days = 0) => {
    const curr = getCurrentSession();
    const cloned = JSON.parse(JSON.stringify(curr));
    cloned.id = `session_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    // NW-26: 사용자 지정 이름이면 '이름 (복사본)', 자동 이름이면 빈 문자열 유지
    if (curr.name && typeof curr.name === "string" && curr.name.trim()) {
      cloned.name = `${curr.name.trim()} (복사본)`.slice(0, 60);
    } else {
      cloned.name = "";
    }

    let statusMsg = "교육 세션이 복제되었습니다.";
    if (days > 0) {
      const shifted = shiftIsoDateLocal(curr.date, days);
      if (shifted.ok) {
        cloned.date = shifted.date;
        statusMsg = `교육 세션이 ${cloned.date}(+${days}일)로 복제되었습니다.`;
      } else {
        statusMsg = "날짜가 없어 날짜 이동 없이 복제했습니다.";
      }
    }

    appState.sessions.push(cloned);
    appState.currentSessionId = cloned.id;
    updateSessionSelectOptions();
    applyCurrentSessionToForm();
    onSessionDataChanged();
    setStatus(statusMsg, days > 0 && statusMsg.includes("날짜가 없어"));
  };

  const btnClone = document.getElementById("btn-clone-session");
  if (btnClone) {
    btnClone.addEventListener("click", () => cloneCurrentSessionWithShift(0));
  }

  // NW-41: 복제 드롭다운 메뉴 (열기/닫기/키보드/바깥 클릭)
  const cloneGroup = document.getElementById("clone-split-group");
  const btnCloneMenu = document.getElementById("btn-clone-menu");
  const clonePopover = document.getElementById("clone-menu-popover");
  if (btnCloneMenu && clonePopover) {
    const closeCloneMenu = (restoreFocus = false) => {
      clonePopover.style.display = "none";
      btnCloneMenu.setAttribute("aria-expanded", "false");
      if (restoreFocus) btnCloneMenu.focus();
    };
    const openCloneMenu = () => {
      clonePopover.style.display = "flex";
      btnCloneMenu.setAttribute("aria-expanded", "true");
      const firstItem = clonePopover.querySelector(".clone-menu-item");
      if (firstItem) firstItem.focus();
    };

    btnCloneMenu.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = clonePopover.style.display !== "none";
      if (isOpen) closeCloneMenu(false);
      else openCloneMenu();
    });

    btnCloneMenu.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openCloneMenu();
      }
    });

    clonePopover.querySelectorAll(".clone-menu-item").forEach((item) => {
      item.addEventListener("click", () => {
        const action = item.getAttribute("data-action");
        closeCloneMenu(false);
        if (action === "monthly") {
          openMonthlyCloneModal();
          return;
        }
        const shiftDays = parseInt(item.getAttribute("data-shift") || "0", 10) || 0;
        cloneCurrentSessionWithShift(shiftDays);
      });
    });

    clonePopover.addEventListener("keydown", (e) => {
      const items = Array.from(clonePopover.querySelectorAll(".clone-menu-item"));
      const idx = items.indexOf(document.activeElement);
      if (e.key === "Escape") {
        e.preventDefault();
        closeCloneMenu(true);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        items[(idx + 1) % items.length]?.focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        items[(idx - 1 + items.length) % items.length]?.focus();
      }
    });

    document.addEventListener("click", (e) => {
      if (clonePopover.style.display !== "none" && (!cloneGroup || !cloneGroup.contains(e.target))) {
        closeCloneMenu(false);
      }
    });
  }

  const btnDel = document.getElementById("btn-delete-session");
  if (btnDel) {
    btnDel.addEventListener("click", () => {
      if (appState.sessions.length <= 1) {
        alert("최소 1개의 교육 세션은 유지되어야 합니다.");
        return;
      }
      if (!confirm("현재 교육 세션을 삭제하시겠습니까?")) return;

      appState.sessions = appState.sessions.filter((s) => s.id !== appState.currentSessionId);
      appState.currentSessionId = appState.sessions[0].id;
      updateSessionSelectOptions();
      applyCurrentSessionToForm();
      onSessionDataChanged();
      setStatus("교육 세션이 삭제되었습니다.");
    });
  }

  const btnPrint1 = document.getElementById("btn-print-gapji");
  const btnPrint2 = document.getElementById("btn-quick-print");
  const doPrint = async () => {
    // Red Team 체크포인트 방어: 인쇄 전 인쇄 영역 내 모든 이미지 로드 및 decode 완료 대기
    const imgs = Array.from(document.querySelectorAll("#print-container img"));
    await Promise.all(
      imgs.map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => { })))
    );
    window.print();
  };

  // NW-16: 인쇄 전 점검 분기 (이슈 0건이면 바로 인쇄, 이슈 있으면 모달 안내)
  const handlePrintRequest = async () => {
    const session = getCurrentSession();
    const issues = collectPreflightIssues(session);
    if (issues.length === 0) {
      await doPrint();
      return;
    }
    showPreflightModal(issues, doPrint);
  };

  if (btnPrint1) btnPrint1.addEventListener("click", handlePrintRequest);
  if (btnPrint2) btnPrint2.addEventListener("click", handlePrintRequest);

  // NW-25: 인쇄 전 PDF 저장 안내 버튼 및 모달 흐름
  const executePdfPrint = async (session) => {
    const origTitle = document.title;
    const suggested = suggestPdfFileName(session);
    document.title = suggested;

    let restored = false;
    const restoreTitle = () => {
      if (restored) return;
      restored = true;
      document.title = origTitle;
    };
    window.addEventListener("afterprint", restoreTitle, { once: true });

    try {
      await doPrint();
    } catch (err) {
      restoreTitle();
      throw err;
    }
  };

  const proceedPdfWithPreflight = async () => {
    const session = getCurrentSession();
    const issues = collectPreflightIssues(session);
    if (issues.length === 0) {
      await executePdfPrint(session);
      return;
    }
    showPreflightModal(issues, () => executePdfPrint(session));
  };

  const handlePdfRequest = async () => {
    const session = getCurrentSession();
    const hideGuide = !!(appState.settings && appState.settings.hidePdfGuide);
    const modal = document.getElementById("modal-pdf-guide");
    if (hideGuide || !modal) {
      await proceedPdfWithPreflight();
      return;
    }

    const filenameEl = document.getElementById("pdf-guide-filename");
    if (filenameEl) {
      filenameEl.textContent = `${suggestPdfFileName(session)}.pdf`;
    }
    const chkHide = document.getElementById("check-hide-pdf-guide");
    if (chkHide) chkHide.checked = false;

    modal.style.display = "flex";
  };

  const btnPdf = document.getElementById("btn-pdf-gapji");
  if (btnPdf) btnPdf.addEventListener("click", handlePdfRequest);

  const modalPdfGuide = document.getElementById("modal-pdf-guide");
  const closePdfGuide = () => {
    if (modalPdfGuide) modalPdfGuide.style.display = "none";
  };
  const btnClosePdfGuide = document.getElementById("btn-close-pdf-guide");
  const btnCancelPdfGuide = document.getElementById("btn-pdf-guide-cancel");
  const btnOpenPdfGuide = document.getElementById("btn-pdf-guide-open");

  if (btnClosePdfGuide) btnClosePdfGuide.addEventListener("click", closePdfGuide);
  if (btnCancelPdfGuide) btnCancelPdfGuide.addEventListener("click", closePdfGuide);
  if (modalPdfGuide) {
    modalPdfGuide.addEventListener("click", (e) => {
      if (e.target === modalPdfGuide) closePdfGuide();
    });
  }
  if (btnOpenPdfGuide) {
    btnOpenPdfGuide.addEventListener("click", async () => {
      const chkHide = document.getElementById("check-hide-pdf-guide");
      if (chkHide && chkHide.checked) {
        if (!appState.settings) appState.settings = {};
        appState.settings.hidePdfGuide = true;
        onSessionDataChanged();
      }
      closePdfGuide();
      await proceedPdfWithPreflight();
    });
  }

  window.handlePdfRequest = handlePdfRequest;
}

function sanitizeFileNamePart(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/[\r\n\t]/g, " ")
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/[\u0000-\u001f\ud800-\udfff]/g, "")
    .replace(/\s+/g, " ")
    .replace(/_+/g, "_")
    .trim();
}

function suggestPdfFileName(session) {
  if (!session || typeof session !== "object") return "안전교육";
  const datePart = sanitizeFileNamePart(session.date || "");
  const sitePart = sanitizeFileNamePart(session.siteName || (appState?.settings?.siteName) || "");
  const eduPart = session.eduType === "special"
    ? "특별교육"
    : (session.eduType === "workchange" ? "작업변경" : (session.eduType === "regular" ? "근로자정기" : (session.eduType === "contractor" ? "특수형태" : (session.eduType === "supervisor" ? "관리감독자" : (session.eduType === "newhire" ? "신규채용" : "")))));

  const parts = [datePart, sitePart, eduPart].filter((p) => p.length > 0 && p !== "_");
  let joined = parts.join("_").replace(/^_+|_+$/g, "");
  if (!joined) return "안전교육";
  if (joined.length > 80) {
    joined = joined.slice(0, 80).replace(/[_ ]+$/g, "");
  }
  return joined || "안전교육";
}
if (typeof window !== "undefined") {
  window.suggestPdfFileName = suggestPdfFileName;
}

// ==========================================================================
// 사진 업로드 및 EXIF/1600px 리사이징 처리 (NW-5 개선)
// ==========================================================================

// 창 전체 OS 파일 드롭 시 브라우저가 화면 전환하며 파일을 여는 기본 동작 차단 (NW-5)
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());

async function handleDropPhotos(files, dropSlotIdx) {
  const fileList = Array.from(files || []);
  if (fileList.length === 0) return;

  const imageFiles = fileList.filter((f) => f.type && f.type.startsWith("image/"));
  if (imageFiles.length === 0) {
    setStatus("이미지 파일만 가능합니다", true);
    return;
  }

  const s = getCurrentSession();
  if (imageFiles.length === 1) {
    // 1장 드롭 시: 해당 슬롯에 적용
    await handleProcessAndUploadPhoto(imageFiles[0], dropSlotIdx);
  } else {
    // 2장 이상 드롭 시: 빈 슬롯부터 순서대로 채움
    const emptySlots = [];
    if (!s.photos[0]) emptySlots.push(0);
    if (!s.photos[1]) emptySlots.push(1);

    let fillOrder = [];
    if (emptySlots.length > 0) {
      fillOrder = [...emptySlots];
      if (fillOrder.includes(dropSlotIdx)) {
        fillOrder = [dropSlotIdx, ...fillOrder.filter((i) => i !== dropSlotIdx)];
      }
      for (let i = 0; i < 2; i++) {
        if (!fillOrder.includes(i)) fillOrder.push(i);
      }
    } else {
      fillOrder = (dropSlotIdx === 0) ? [0, 1] : [1, 0];
    }

    let fileIdx = 0;
    for (const slot of fillOrder) {
      if (fileIdx < imageFiles.length && fileIdx < 2) {
        await handleProcessAndUploadPhoto(imageFiles[fileIdx], slot);
        fileIdx++;
      }
    }

    if (imageFiles.length > 2) {
      setStatus(`관련 사진은 최대 2장까지 등록 가능합니다 (초과 ${imageFiles.length - 2}장 제외)`, false);
    }
  }
}

function initPhotoSlotEvents() {
  const cards = document.querySelectorAll(".photo-slot-card");
  cards.forEach((card) => {
    const idx = parseInt(card.dataset.index, 10);
    const dropzone = card.querySelector(".photo-preview-dropzone");
    const fileInput = card.querySelector(".file-input-photo");
    const deleteBtn = card.querySelector(".btn-delete-photo");

    // 클릭 시 파일 선택
    dropzone.addEventListener("click", () => fileInput.click());

    // 파일 선택 핸들러
    fileInput.addEventListener("change", async (e) => {
      if (e.target.files && e.target.files.length > 0) {
        await handleDropPhotos(e.target.files, idx);
      }
      fileInput.value = "";
    });

    // 드래그 앤 드롭
    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.classList.add("dragover");
    });
    dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
    dropzone.addEventListener("drop", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove("dragover");
      if (e.dataTransfer && e.dataTransfer.files) {
        await handleDropPhotos(e.dataTransfer.files, idx);
      }
    });

    // 삭제 버튼
    deleteBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const s = getCurrentSession();
      const oldFile = s.photos[idx];
      if (oldFile) {
        try {
          await tauriInvoke("delete_image", { name: oldFile });
        } catch (err) {
          console.warn("사진 삭제 오류 무시:", err);
        }
      }
      s.photos[idx] = "";
      restorePhotoSlotsUI(s);
      onSessionDataChanged();
    });
  });

  // 붙여넣기(Paste) 지원 (NW-28: 갑지 탭에서만 동작)
  window.addEventListener("paste", async (e) => {
    const activeTab = document.querySelector(".nav-tab.active")?.dataset.tab;
    if (activeTab !== "gapji") return;
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf("image") !== -1) {
        const file = items[i].getAsFile();
        if (file) {
          const s = getCurrentSession();
          // 빈 슬롯 찾기
          const targetIdx = s.photos[0] ? 1 : 0;
          await handleProcessAndUploadPhoto(file, targetIdx);
          break;
        }
      }
    }
  });
}

// 1600px 최적화 리사이즈 후 저장
async function handleProcessAndUploadPhoto(file, slotIndex) {
  try {
    setStatus(`사진 ${slotIndex + 1} 처리 중...`);
    const resizedBlob = await resizeImageToMax1600(file);
    const arrayBuf = await resizedBlob.arrayBuffer();
    const bytes = Array.from(new Uint8Array(arrayBuf));

    const s = getCurrentSession();
    const safeName = `photo_${s.id}_${slotIndex + 1}_${Date.now()}.jpg`;

    // 기존 사진 삭제 시도
    if (s.photos[slotIndex]) {
      try {
        await tauriInvoke("delete_image", { name: s.photos[slotIndex] });
      } catch (delErr) { }
    }

    // 새 사진 저장
    const savedName = await tauriInvoke("save_image", { name: safeName, bytes: bytes });
    if (!s.photos) s.photos = ["", ""];
    s.photos[slotIndex] = savedName;

    restorePhotoSlotsUI(s);
    onSessionDataChanged();
    setStatus(`사진 ${slotIndex + 1} 등록 완료`);
  } catch (err) {
    console.error("사진 업로드 실패:", err);
    alert("사진 처리 실패: " + err.message);
    setStatus("사진 업로드 실패", true);
  }
}

// 캔버스를 이용한 최대 1600px 리사이즈 (EXIF orientation 자동 지원)
function resizeImageToMax1600(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxDim = 1600;
      let width = img.width;
      let height = img.height;

      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error("캔버스 이미지 변환 실패"));
        },
        "image/jpeg",
        0.88
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("이미지 파일을 읽을 수 없습니다."));
    };
    img.src = url;
  });
}

// 사진 슬롯 폼 UI 반영
async function restorePhotoSlotsUI(session) {
  for (let idx = 0; idx < 2; idx++) {
    const card = document.getElementById(`slot-photo-${idx + 1}`);
    if (!card) continue;
    const dropzone = card.querySelector(".photo-preview-dropzone");
    const emptyHint = card.querySelector(".dropzone-empty");
    const imgTag = card.querySelector(".photo-img-tag");
    const deleteBtn = card.querySelector(".btn-delete-photo");

    const fileName = session.photos && session.photos[idx];
    if (fileName) {
      try {
        const bytes = await tauriInvoke("read_image", { name: fileName });
        const blob = new Blob([new Uint8Array(bytes)], { type: "image/jpeg" });
        imgTag.src = URL.createObjectURL(blob);
        imgTag.style.display = "block";
        emptyHint.style.display = "none";
        deleteBtn.style.display = "inline-flex";
      } catch (err) {
        imgTag.style.display = "none";
        emptyHint.style.display = "flex";
        deleteBtn.style.display = "none";
      }
    } else {
      imgTag.src = "";
      imgTag.style.display = "none";
      emptyHint.style.display = "flex";
      deleteBtn.style.display = "none";
    }
  }
}

// ==========================================================================
// A4 실시간 미리보기 렌더링
// ==========================================================================
async function renderAllPreviews() {
  const session = getCurrentSession();

  // 1쪽: 본 갑지 렌더링
  await renderSingleGapjiSheet("sheet-main", session, false);

  // 2쪽: MSDS 갑지 렌더링 (동반 출력 옵션)
  const msdsSheet = document.getElementById("sheet-msds");
  const isMsds = (session.includeMsds !== false);

  if (isMsds) {
    msdsSheet.style.display = "flex";
    await renderSingleGapjiSheet("sheet-msds", session, true);
  } else {
    msdsSheet.style.display = "none";
  }

  // NW-42: 참석자 명단 시트 렌더링 (MSDS 뒤, 교안 앞)
  const rosterPagesCount = renderRosterSheets(session);

  // NW-10: 선택된 교안 시트들 렌더링 (순서: 갑지 → MSDS → 교안 → 첨부 → 증빙)
  const lessonContainer = document.getElementById("sheets-lesson-container");
  let lessonPagesCount = 0;
  if (lessonContainer) {
    const selectedLessonIds = Array.isArray(session.lessonSelected) ? session.lessonSelected : [];
    const connectedLessons = getConnectedLessonsForSession(session);
    const activeLessons = connectedLessons.filter((l) => selectedLessonIds.includes(l.id));

    const pagesToRender = [];
    for (const lesson of activeLessons) {
      const incPages = (lesson.pages || []).filter((p) => p.include);
      for (const p of incPages) {
        pagesToRender.push({
          lessonId: lesson.id,
          lessonTitle: lesson.title,
          file: p.file
        });
      }
    }

    lessonPagesCount = pagesToRender.length;
    if (lessonPagesCount === 0) {
      lessonContainer.innerHTML = "";
      lessonContainer.style.display = "none";
    } else {
      lessonContainer.style.display = "contents";
      let html = "";
      for (let idx = 0; idx < pagesToRender.length; idx++) {
        const item = pagesToRender[idx];
        html += `
          <div class="a4-sheet sheet-lesson" id="sheet-lesson-${idx}" data-lesson-id="${escapeHtml(item.lessonId)}">
            <img class="lesson-sheet-img" id="lesson-sheet-img-${idx}" alt="${escapeHtml(item.lessonTitle)} (${idx + 1}쪽)" loading="eager">
          </div>
        `;
      }
      lessonContainer.innerHTML = html;

      for (let idx = 0; idx < pagesToRender.length; idx++) {
        const item = pagesToRender[idx];
        const imgEl = document.getElementById(`lesson-sheet-img-${idx}`);
        if (imgEl) {
          const url = await getImageBlobUrl(item.file);
          if (url) {
            imgEl.src = url;
          }
        }
      }
    }
  }

  // 3쪽 이후: 선택된 첨부 시트들 렌더링 (NW-3: A4 세로 미리보기 및 묶음 인쇄 연동)
  const attachContainer = document.getElementById("sheets-attach-container");
  let selectedPages = [];
  if (attachContainer) {
    const selectedIds = Array.isArray(session.selectedAttaches) ? session.selectedAttaches : [];
    selectedPages = attachList
      .filter((a) => selectedIds.includes(a.id))
      .sort((a, b) => a.id - b.id);

    if (selectedPages.length === 0) {
      attachContainer.innerHTML = "";
    } else {
      let html = "";
      for (const page of selectedPages) {
        const bgSrc = await attachImageSrc(page);
        html += `
          <div class="a4-sheet sheet-attach" id="sheet-attach-${page.id}" data-attach-id="${page.id}">
            <img class="attach-sheet-bg" src="${escapeHtml(bgSrc)}" alt="${escapeHtml(page.title)}" loading="eager">
            <div class="attach-sheet-overlays" id="sheet-attach-overlays-${page.id}"></div>
          </div>
        `;
      }
      attachContainer.innerHTML = html;

      // 오버레이 배치 주입
      const overlays = Array.isArray(session.attachOverlays) ? session.attachOverlays : [];
      for (const page of selectedPages) {
        const pageOverlays = overlays.filter((o) => o.page === page.id);
        const overlayBox = document.getElementById(`sheet-attach-overlays-${page.id}`);
        if (overlayBox && pageOverlays.length > 0) {
          for (const ov of pageOverlays) {
            if (ov.type === "text") {
              const el = document.createElement("div");
              el.className = "sheet-overlay-item sheet-text-overlay";
              el.dataset.ovId = ov.id;
              applyOverlayBoxGeometry(el, ov);
              applyTextOverlayPresentation(el, ov, "sheet-text-content");
              overlayBox.appendChild(el);
            } else {
              const imgUrl = await getImageBlobUrl(ov.imageFile);
              if (imgUrl) {
                const el = document.createElement("div");
                el.className = "sheet-overlay-item";
                el.dataset.ovId = ov.id;
                applyOverlayBoxGeometry(el, ov);
                if (ov.multiply !== false) {
                  el.style.mixBlendMode = "multiply";
                }
                el.innerHTML = `<img src="${imgUrl}" alt="서명/도장">`;
                overlayBox.appendChild(el);
              }
            }
          }
        }
      }
    }
  }

  // 4쪽 이후: 증빙 사진 시트들 렌더링 (NW-6: 신분증·기초안전보건교육이수증)
  const evidenceContainer = document.getElementById("sheets-evidence-container");
  let evidencePagesCount = 0;
  if (evidenceContainer) {
    const ev = session.evidence;
    const items = (ev && Array.isArray(ev.items)) ? ev.items : [];
    if (ev && ev.enabled && items.length > 0) {
      evidenceContainer.style.display = "contents";
      const perPage = ev.perPage || 4;
      evidencePagesCount = Math.ceil(items.length / perPage);
      let html = "";
      for (let p = 0; p < evidencePagesCount; p++) {
        html += `<div class="a4-sheet sheet-evidence" id="sheet-evidence-${p}">`;
        html += `<div class="evidence-page-grid grid-evidence-${perPage}">`;
        for (let i = 0; i < perPage; i++) {
          const itemIdx = p * perPage + i;
          if (itemIdx < items.length) {
            const item = items[itemIdx];
            const isSelected = (item.id === selectedEvidenceId);
            html += `<div class="evidence-slot ${isSelected ? 'selected-preview' : ''}" id="evidence-slot-${item.id}" data-id="${item.id}" title="클릭하여 편집">`;
            html += `<img class="evidence-slot-img" id="ev-slot-img-${item.id}" alt="증빙 사진" loading="eager">`;
            html += `</div>`;
          } else {
            html += `<div class="evidence-slot slot-empty"></div>`;
          }
        }
        html += `</div></div>`;
      }
      evidenceContainer.innerHTML = html;

      // 주입 및 스타일 적용
      for (const item of items) {
        const imgEl = document.getElementById(`ev-slot-img-${item.id}`);
        if (imgEl) {
          const url = await getImageBlobUrl(item.file);
          if (url) {
            imgEl.onload = () => {
              applyEvidenceTransformToImg(imgEl, item, perPage);
            };
            imgEl.src = url;
            if (imgEl.complete && imgEl.naturalWidth > 0) {
              applyEvidenceTransformToImg(imgEl, item, perPage);
            }
          }
        }
      }
    } else {
      evidenceContainer.innerHTML = "";
      evidenceContainer.style.display = "none";
    }
  }

  // 쪽 수 요약 갱신 (갑지 + 명단 + 교안 + 첨부 + 증빙)
  const gapjiCount = 1 + (isMsds ? 1 : 0);
  const attachCount = selectedPages.length;
  const totalPages = gapjiCount + rosterPagesCount + lessonPagesCount + attachCount + evidencePagesCount;

  const counter = document.getElementById("preview-page-counter");
  if (counter) {
    let summaryText = `총 ${totalPages}쪽 (갑지 ${gapjiCount}`;
    if (rosterPagesCount > 0) summaryText += ` + 명단 ${rosterPagesCount}쪽`;
    if (lessonPagesCount > 0) summaryText += ` + 교안 ${lessonPagesCount}쪽`;
    if (attachCount > 0) summaryText += ` + 첨부 ${attachCount}장`;
    if (evidencePagesCount > 0) summaryText += ` + 증빙 ${evidencePagesCount}쪽`;
    summaryText += `)`;
    counter.textContent = summaryText;
  }

  const btnPrint1 = document.getElementById("btn-print-gapji");
  if (btnPrint1) {
    btnPrint1.textContent = `🖨️ A4 인쇄 / PDF (총 ${totalPages}쪽)`;
  }
  const btnPrint2 = document.getElementById("btn-quick-print");
  if (btnPrint2) {
    btnPrint2.textContent = `🖨️ 인쇄 (${totalPages}쪽)`;
  }

  // NW-45: 실제 렌더 결과 기반 3줄 가드 갱신
  updateMsdsLineGuard();
}

// 단일 A4 시트 HTML 렌더링 (isMsdsPage = true 면 2쪽 MSDS 갑지)
async function renderSingleGapjiSheet(containerId, session, isMsdsPage) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const siteName = session.siteName || appState.settings.siteName || "OO 건설현장 공사";
  const place = session.place || appState.settings.defaultPlace || "안전교육장";
  const dateStr = formatDateKorean(session.date);
  const educator = session.educator || appState.settings.educator || "안전관리자 : 강민호";
  const headcount = session.headcount || 6;
  const contractor = session.contractor || appState.settings.contractor || "㈜바람종합건설";

  const timeDisplay = isMsdsPage
    ? (session.msdsTimeText || "1시간(10:00~11:00)")
    : (session.timeText || "2시간(08:00~10:00)");

  // 1. 상단 분류 체크: "안전"에 빨간 타원 고정 표시 (환경/품질은 □ 유지)
  const renderCat = (catName) => {
    const isSafety = (catName === "안전");
    return `
      <div class="check-item">
        ${isSafety ? '<div class="category-stamp"></div>' : ""}
        <span class="box-char">□</span>${catName}
      </div>
    `;
  };

  // 2. 교육종류 4행 구성 (선택된 행은 체크박스와 라벨 글자 전체를 감싸는 빨간 타원 배치; 부기 옵션 지원)
  const fourthLabel = isMsdsPage ? "MSDS 안전교육" : "신규채용자교육";
  const isRegular = !isMsdsPage && (session.eduType === "regular");
  const isWorkchange = !isMsdsPage && (session.eduType === "workchange");
  const isContractor = !isMsdsPage && (session.eduType === "contractor");
  const isSupervisor = !isMsdsPage && (session.eduType === "supervisor");
  const isSpecial = !isMsdsPage && (session.eduType === "special");
  const isContractorSpecial = isSpecial && (session.contractorSpecial === true);
  const isFourth = isMsdsPage || (session.eduType === "newhire") || isContractor || isWorkchange;
  const fourthSubNote = isContractor
    ? '<span class="edu-type-subnote">(특수형태근로)</span>'
    : (isWorkchange ? '<span class="edu-type-subnote">(작업내용 변경)</span>' : "");
  const fourthStampClass = isContractor ? " stamp-wide" : (isWorkchange ? " stamp-wider" : "");
  const specialSubNote = isContractorSpecial ? '<span class="edu-type-subnote">(특수형태근로)</span>' : "";
  const specialStampClass = isContractorSpecial ? " stamp-wider" : "";

  const eduTypeRowsHtml = `
    <div class="edu-type-row-item">
      ${isRegular ? '<div class="edu-type-stamp"></div>' : ""}
      <span class="box-char">□</span>근로자 정기교육
    </div>
    <div class="edu-type-row-item">
      ${isSupervisor ? '<div class="edu-type-stamp"></div>' : ""}
      <span class="box-char">□</span>관리감독자교육
    </div>
    <div class="edu-type-row-item">
      ${isSpecial ? `<div class="edu-type-stamp${specialStampClass}"></div>` : ""}
      <span class="box-char">□</span>위험작업 특별교육${specialSubNote}
    </div>
    <div class="edu-type-row-item">
      ${isFourth ? `<div class="edu-type-stamp${fourthStampClass}"></div>` : ""}
      <span class="box-char">□</span>${fourthLabel}${fourthSubNote}
    </div>
  `;

  // 3. 결재 도장 이미지 URL 가져오기
  const stampSlots = ["charge", "safety", "director"];
  const stampUrls = {};
  for (const slot of stampSlots) {
    const fname = appState.stamps[slot];
    if (fname) {
      try {
        const bytes = await tauriInvoke("read_image", { name: fname });
        stampUrls[slot] = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
      } catch (err) {
        stampUrls[slot] = "";
      }
    } else {
      stampUrls[slot] = "";
    }
  }

  // 4. 교육 내용 구성
  const showExtra = (session.showExtra !== false);
  let contentHtml = "";
  if (isMsdsPage) {
    // MSDS 교육 내용
    const msdsData = legalTexts.msds;
    const msdsExtraText = (typeof session.msdsExtra === "string") ? session.msdsExtra : (msdsData.extra || "");
    contentHtml = `
      <div class="legal-section-title legal-title-orange">${escapeHtml(msdsData.title || "[법적 필수 교육내용]")}</div>
      <ol class="legal-item-list orange-list" style="padding-left: 14pt;">
        ${(msdsData.items || []).map((it) => `<li>${escapeHtml(it)}</li>`).join("")}
      </ol>
      <div class="extra-section-title">${escapeHtml(msdsData.extraTitle || "[기타물질]")}</div>
      <div class="extra-section-content">${escapeHtml(msdsExtraText)}</div>
    `;
  } else if (session.eduType === "newhire" || session.eduType === "workchange") {
    // 신규채용자 교육 / 작업내용 변경 시 교육 내용 (별표5 제1호 다목 11항목 공용)
    const nhData = legalTexts.newhire;
    const nhExtraVal = (typeof session.extraNote === "string") ? session.extraNote : (nhData.defaultExtra || "");
    const extraBlock = (showExtra && nhExtraVal.trim())
      ? `<div class="extra-section-title">${escapeHtml(nhData.extraTitle || "[기타 현장 추가]")}</div>
      <div class="extra-section-content">${escapeHtml(nhExtraVal)}</div>`
      : "";
    contentHtml = `
      <div class="legal-section-title legal-title-blue">${escapeHtml(nhData.title || "[법적 필수 교육내용]")}</div>
      <ul class="legal-item-list blue-list">
        ${(nhData.items || []).map((it) => `<li>○ ${escapeHtml(it)}</li>`).join("")}
      </ul>
      ${extraBlock}
    `;
  } else if (session.eduType === "regular") {
    // 근로자 정기교육 내용 (별표5 제1호 가목 8항목)
    const rgData = legalTexts.regular || {};
    const rgExtraVal = (typeof session.extraNote === "string") ? session.extraNote : "";
    const extraBlock = (showExtra && rgExtraVal.trim())
      ? `<div class="extra-section-title">${escapeHtml(rgData.extraTitle || "[기타 현장 추가]")}</div>
      <div class="extra-section-content">${escapeHtml(rgExtraVal)}</div>`
      : "";
    contentHtml = `
      <div class="legal-section-title legal-title-blue">${escapeHtml(rgData.title || "[법적 필수 교육내용]")}</div>
      <ul class="legal-item-list blue-list">
        ${(rgData.items || []).map((it) => `<li>○ ${escapeHtml(it)}</li>`).join("")}
      </ul>
      ${extraBlock}
    `;
  } else if (session.eduType === "contractor") {
    // 특수형태근로종사자 최초 노무제공 시 교육 내용 (별표5 제4호 가목 14항목)
    const ctData = legalTexts.contractor || {};
    const introBlock = ctData.intro
      ? `<div class="legal-intro-text" style="font-size: 0.9em; color: #334155; margin: 1pt 0 3pt; line-height: 1.3;">${escapeHtml(ctData.intro)}</div>`
      : "";
    const ctExtraVal = (typeof session.extraNote === "string") ? session.extraNote : "";
    const extraBlock = (showExtra && ctExtraVal.trim())
      ? `<div class="extra-section-title">${escapeHtml(ctData.extraTitle || "[기타 현장 추가]")}</div>
      <div class="extra-section-content">${escapeHtml(ctExtraVal)}</div>`
      : "";
    contentHtml = `
      <div class="legal-section-title legal-title-blue">${escapeHtml(ctData.title || "[법적 필수 교육내용]")}</div>
      ${introBlock}
      <ul class="legal-item-list blue-list">
        ${(ctData.items || []).map((it) => `<li>○ ${escapeHtml(it)}</li>`).join("")}
      </ul>
      ${extraBlock}
    `;
  } else if (session.eduType === "supervisor") {
    // 관리감독자 정기교육 내용 (별표5 1의2 가목 13항목)
    const svData = legalTexts.supervisor || {};
    const svExtraVal = (typeof session.extraNote === "string") ? session.extraNote : "";
    const extraBlock = (showExtra && svExtraVal.trim())
      ? `<div class="extra-section-title">${escapeHtml(svData.extraTitle || "[기타 현장 추가]")}</div>
      <div class="extra-section-content">${escapeHtml(svExtraVal)}</div>`
      : "";
    contentHtml = `
      <div class="legal-section-title legal-title-blue">${escapeHtml(svData.title || "[법적 필수 교육내용]")}</div>
      <ul class="legal-item-list blue-list">
        ${(svData.items || []).map((it) => `<li>○ ${escapeHtml(it)}</li>`).join("")}
      </ul>
      ${extraBlock}
    `;
  } else {
    // 위험작업 특별교육 내용 (NW-4: 40종 중 선택 작업 + 공통 10개 항목 1회 결합)
    const sp = legalTexts.special || {};
    const selectedKeys = session.specialWorks || [];
    const includeCommon = (session.includeCommonEdu !== false);
    let itemsHtml = "";
    let totalLineCount = 0;

    if (selectedKeys.length === 0) {
      itemsHtml = `<li style="color: #64748b; font-style: italic;">선택된 위험작업 없음 (작업을 선택하세요)</li>`;
    } else {
      selectedKeys.forEach((k) => {
        const w = (specialEduData.works || []).find((x) => x.id === k || String(x.no) === String(k));
        if (w) {
          itemsHtml += `<li style="font-weight: bold; margin-top: 4px; color: #004098;">[${escapeHtml(w.label)}]</li>`;
          totalLineCount += 1;
          if (w.status !== "확정") {
            itemsHtml += `<li style="color: #64748b; font-style: italic;">(교육내용 확인 필요)</li>`;
            totalLineCount += 1;
          } else if (w.items && w.items.length > 0) {
            w.items.forEach((it) => {
              itemsHtml += `<li>${escapeHtml(it)}</li>`;
              totalLineCount += 1;
            });
          }
        }
      });

      // 공통 법적 교육내용 (10개 항목) - 선택 작업이 여러 개여도 단 한 번만 마지막에 추가
      if (includeCommon && specialEduData.common && Array.isArray(specialEduData.common.items)) {
        itemsHtml += `<li style="font-weight: bold; margin-top: 6px; color: #004098;">${escapeHtml(specialEduData.common.title || "<공통 법적 교육내용>")}</li>`;
        totalLineCount += 1;
        specialEduData.common.items.forEach((it) => {
          itemsHtml += `<li>${escapeHtml(it)}</li>`;
          totalLineCount += 1;
        });
      }
    }

    const spExtraVal = (typeof session.extraNote === "string") ? session.extraNote : "";
    const extraBlock = (showExtra && spExtraVal.trim())
      ? `<div class="extra-section-title">[기타 현장 추가]</div>
      <div class="extra-section-content">${escapeHtml(spExtraVal)}</div>`
      : "";
    contentHtml = `
      <div class="legal-section-title legal-title-blue">${escapeHtml(sp.title || "[법적 필수 교육내용]")}</div>
      <ul class="legal-item-list blue-list" style="list-style-type: none; padding-left: 0; margin-left: 0;">
        ${itemsHtml}
      </ul>
      ${extraBlock}
    `;
  }

  // 5. 사진 2장 URL 가져오기
  const photoUrls = ["", ""];
  for (let idx = 0; idx < 2; idx++) {
    const pf = session.photos && session.photos[idx];
    if (pf) {
      try {
        const bytes = await tauriInvoke("read_image", { name: pf });
        photoUrls[idx] = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
      } catch (err) {
        photoUrls[idx] = "";
      }
    }
  }

  // 6. 최종 시트 마크업 조립
  container.innerHTML = `
    <!-- 상단 헤더 (분류 및 메인 제목) -->
    <div class="sheet-top-header">
      <div class="category-check-box">
        ${renderCat("안전")}
        ${renderCat("환경")}
        ${renderCat("품질")}
      </div>
      <div class="sheet-main-title">교육실시 결과</div>
    </div>

    <!-- 상단 1번 표 (교육종류 + 결재란) -->
    <table class="sheet-table table-upper">
      <colgroup>
        <col class="col-edu-type-title">
        <col class="col-edu-type-list">
        <col class="col-approval-sign">
        <col class="col-approval-slot">
        <col class="col-approval-slot">
        <col class="col-approval-slot">
      </colgroup>
      <tbody>
        <tr>
          <td rowspan="4" class="cell-center cell-bold edu-type-title-cell">교육종류</td>
          <td rowspan="4" style="vertical-align: top; padding: 0;">
            ${eduTypeRowsHtml}
          </td>
          <td rowspan="4" class="cell-center approval-sign-title">결재</td>
          <td class="approval-role-header">담 당</td>
          <td class="approval-role-header">안전/보건</td>
          <td class="approval-role-header">소 장</td>
        </tr>
        <tr>
          <td rowspan="3" class="approval-slot-cell">
            ${stampUrls.charge ? `<img src="${stampUrls.charge}" alt="담당 도장">` : ""}
          </td>
          <td rowspan="3" class="approval-slot-cell">
            ${stampUrls.safety ? `<img src="${stampUrls.safety}" alt="안전 도장">` : ""}
          </td>
          <td rowspan="3" class="approval-slot-cell">
            ${stampUrls.director ? `<img src="${stampUrls.director}" alt="소장 도장">` : ""}
          </td>
        </tr>
      </tbody>
    </table>

    <!-- 중간 2번 표 (현장 정보 및 일시) -->
    <table class="sheet-table table-info">
      <colgroup>
        <col class="col-info-label">
        <col class="col-info-val">
      </colgroup>
      <tbody>
        <tr>
          <td class="info-label-cell">현 장 명</td>
          <td class="info-val-cell cell-bold">${escapeHtml(siteName)}</td>
        </tr>
        <tr>
          <td class="info-label-cell">일   시</td>
          <td class="info-val-cell">${escapeHtml(dateStr)}</td>
        </tr>
        <tr>
          <td class="info-label-cell">장   소</td>
          <td class="info-val-cell">${escapeHtml(place)}</td>
        </tr>
        <tr>
          <td class="info-label-cell info-label-long">교육참석인원/시간</td>
          <td class="info-val-cell">${escapeHtml(headcount)}명 / ${escapeHtml(timeDisplay)}</td>
        </tr>
        <tr>
          <td class="info-label-cell">교육실시자</td>
          <td class="info-val-cell">${escapeHtml(educator)}</td>
        </tr>
      </tbody>
    </table>

    <!-- 본문 3번 표 (교육 내용 + 관련 사진) -->
    <table class="sheet-table table-body-header">
      <colgroup>
        <col class="col-body-left">
        <col class="col-body-right">
      </colgroup>
      <tbody>
        <tr>
          <td class="body-header-cell">교육 내용</td>
          <td class="body-header-cell">관련 사진</td>
        </tr>
      </tbody>
    </table>
    <table class="sheet-table table-body-content">
      <colgroup>
        <col class="col-body-left">
        <col class="col-body-right">
      </colgroup>
      <tbody>
        <tr>
          <td class="body-content-cell">
            <div class="body-content-wrapper">
              ${contentHtml}
            </div>
          </td>
          <td class="body-photo-cell">
            <div class="photo-dual-container">
              <div class="photo-cell-top">
                ${photoUrls[0] ? `<img src="${photoUrls[0]}" alt="현장 사진 1">` : '<span class="photo-empty-hint">사진 1</span>'}
              </div>
              <div class="photo-cell-bottom">
                ${photoUrls[1] ? `<img src="${photoUrls[1]}" alt="현장 사진 2">` : '<span class="photo-empty-hint">사진 2</span>'}
              </div>
            </div>
          </td>
        </tr>
      </tbody>
    </table>

    <!-- 하단 첨부 표 -->
    <table class="sheet-table table-attach">
      <colgroup>
        <col class="col-info-label">
        <col class="col-info-val">
      </colgroup>
      <tbody>
        <tr>
          <td class="attach-label-cell">첨   부</td>
          <td class="attach-val-cell cell-bold">1. 세부교육 내용    2. 참석자 명단</td>
        </tr>
      </tbody>
    </table>

    <!-- 최하단 시공사 상호 -->
    <div class="sheet-contractor-footer">${escapeHtml(contractor)}</div>
  `;

  // NW-12: 갑지 DOM 렌더링 직후 실제 렌더 높이를 실측하여 점진적 글자 크기/간격 자동 맞춤
  fitGapjiContentToCell(container, session, isMsdsPage);
}

// NW-12: 갑지 교육내용 실측 기반 점진적 축소 헬퍼
function fitGapjiContentToCell(container, session, isMsdsPage) {
  const cell = container.querySelector(".body-content-cell");
  const wrapper = container.querySelector(".body-content-wrapper");
  if (!cell || !wrapper) return;

  const cs = window.getComputedStyle(cell);
  const padTop = parseFloat(cs.paddingTop) || 0;
  const padBottom = parseFloat(cs.paddingBottom) || 0;
  // 342.8pt - 20pt = 322.8pt (96/72 pt->px 약 430.4px)
  const fallbackH = 322.8 * (96 / 72);
  const maxAvailableH = (cell.clientHeight > (padTop + padBottom))
    ? (cell.clientHeight - padTop - padBottom)
    : fallbackH;

  const steps = ["", "fit-step-1", "fit-step-2", "fit-step-3", "fit-step-4", "fit-step-5"];

  wrapper.className = "body-content-wrapper";
  let overflowed = false;

  for (let i = 0; i < steps.length; i++) {
    wrapper.className = "body-content-wrapper" + (steps[i] ? " " + steps[i] : "");
    // scrollHeight가 가용 높이 이하이면 최적 단계 (1px 오차 허용)
    if (wrapper.scrollHeight <= maxAvailableH + 1) {
      overflowed = false;
      break;
    }
    overflowed = true;
  }

  // 최종 단계에서도 넘칠 때만 배너 표시 (특별교육 갑지)
  if (!isMsdsPage && session && session.eduType === "special") {
    const overflowWarning = document.getElementById("special-works-overflow-warning");
    if (overflowWarning) {
      overflowWarning.style.display = overflowed ? "block" : "none";
    }
  }
}

// ==========================================================================
// 미리보기 배율 맞춤
// ==========================================================================
function initScaleControls() {
  const container = document.getElementById("print-container");
  const viewport = document.getElementById("preview-viewport");
  const btnFit = document.getElementById("btn-scale-fit");
  const btn100 = document.getElementById("btn-scale-100");

  const applyFit = () => {
    if (!container || !viewport) return;
    const vpWidth = viewport.clientWidth - 40;
    // A4 sheet width in px at 96dpi ≈ 794px
    const a4Px = 794;
    const scale = Math.min(Math.max(vpWidth / a4Px, 0.45), 1.2);
    container.style.transform = `scale(${scale})`;
  };

  if (btnFit) btnFit.addEventListener("click", applyFit);
  if (btn100) {
    btn100.addEventListener("click", () => {
      if (container) container.style.transform = "scale(1)";
    });
  }

  window.addEventListener("resize", () => {
    applyFit();
  });

  // 초기 렌더 후 화면 맞춤
  setTimeout(applyFit, 300);
}

// ==========================================================================
// NW-15: 가운데 입력·편집 화면 확대/축소 (화면 배율 80%~150%)
// ==========================================================================
let currentContentZoom = 1.0;

function getContentZoom() {
  return currentContentZoom || 1.0;
}

function setContentZoom(zoomVal, save = true) {
  // 80% ~ 150%, 10% 단위 반올림
  const rounded = Math.round(zoomVal * 10) / 10;
  const clamped = Math.max(0.8, Math.min(1.5, rounded));
  currentContentZoom = clamped;

  const mainContent = document.querySelector(".main-content");
  if (mainContent) {
    mainContent.style.zoom = String(clamped);
  }

  const label = document.getElementById("content-zoom-val");
  if (label) {
    label.textContent = `${Math.round(clamped * 100)}%`;
  }

  if (save) {
    if (appState && appState.settings) {
      appState.settings.contentZoom = clamped;
    }
    onSessionDataChanged();
  }
}

function initContentZoomControls() {
  const btnOut = document.getElementById("btn-zoom-out");
  const btnIn = document.getElementById("btn-zoom-in");
  const btnReset = document.getElementById("btn-zoom-reset");

  if (btnOut) {
    btnOut.addEventListener("click", () => {
      setContentZoom(currentContentZoom - 0.1);
    });
  }

  if (btnIn) {
    btnIn.addEventListener("click", () => {
      setContentZoom(currentContentZoom + 0.1);
    });
  }

  if (btnReset) {
    btnReset.addEventListener("click", () => {
      setContentZoom(1.0);
    });
  }

  // Ctrl + 마우스휠 (가운데 main-content 위에서만 동작, 브라우저 기본 줌 방어)
  window.addEventListener("wheel", (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault(); // WebView2 브라우저 기본 전체 줌 차단

    const mainContent = document.querySelector(".main-content");
    if (!mainContent || !mainContent.contains(e.target)) return;

    // 모달 오버레이 위에서는 가운데 배율 변경 제외
    if (e.target.closest(".modal-overlay") || e.target.closest(".modal-dialog")) return;

    if (e.deltaY < 0) {
      setContentZoom(currentContentZoom + 0.1);
    } else if (e.deltaY > 0) {
      setContentZoom(currentContentZoom - 0.1);
    }
  }, { passive: false });

  // Ctrl + '+', '-', '0' 단축키 지원
  window.addEventListener("keydown", (e) => {
    if (!e.ctrlKey) return;

    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      setContentZoom(currentContentZoom + 0.1);
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      setContentZoom(currentContentZoom - 0.1);
    } else if (e.key === "0") {
      e.preventDefault();
      setContentZoom(1.0);
    }
  });
}

// ==========================================================================
// NW-27: 현대적 UI 테마 및 다크 모드 (3상태: light / dark / system)
// ==========================================================================

function getSystemTheme() {
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
}

function resolveEffectiveTheme(themePref) {
  if (themePref === "dark") return "dark";
  if (themePref === "light") return "light";
  return getSystemTheme();
}

function applyTheme(themePref, save = true) {
  const pref = ["light", "dark", "system"].includes(themePref) ? themePref : "system";
  if (!appState.settings) appState.settings = {};
  appState.settings.theme = pref;

  const effective = resolveEffectiveTheme(pref);
  document.documentElement.setAttribute("data-theme", effective);

  try {
    localStorage.setItem("nw-theme", pref);
  } catch (_) {}

  // 버튼 아이콘 및 툴팁 갱신
  const btn = document.getElementById("btn-theme-toggle");
  if (btn) {
    const iconMap = { light: "☀️", dark: "🌙", system: "🖥️" };
    const labelMap = { light: "라이트 모드", dark: "다크 모드", system: "시스템 자동" };
    btn.textContent = iconMap[pref] || "🖥️";
    btn.title = `화면 테마: ${labelMap[pref]} (클릭하여 전환)`;
    btn.setAttribute("aria-label", `현재 테마: ${labelMap[pref]}`);
  }

  if (save && typeof onSessionDataChanged === "function") {
    onSessionDataChanged();
  }
}

function initThemeToggle() {
  const btn = document.getElementById("btn-theme-toggle");
  if (btn) {
    btn.addEventListener("click", () => {
      const current = appState.settings?.theme || "system";
      const cycle = { light: "dark", dark: "system", system: "light" };
      const next = cycle[current] || "light";
      applyTheme(next, true);
    });
  }

  // OS 테마 변경 감지
  if (typeof window !== "undefined" && window.matchMedia) {
    try {
      const mql = window.matchMedia("(prefers-color-scheme: dark)");
      const handler = () => {
        if ((appState.settings?.theme || "system") === "system") {
          applyTheme("system", false);
        }
      };
      if (mql.addEventListener) {
        mql.addEventListener("change", handler);
      } else if (mql.addListener) {
        mql.addListener(handler);
      }
    } catch (_) {}
  }

  // 초기 적용
  const savedPref = appState.settings?.theme || "system";
  applyTheme(savedPref, false);
}

// ==========================================================================
// NW-21: 컬럼(패널) 너비 드래그 조절
// ==========================================================================
const DEFAULT_COL_WIDTHS = {
  sidebar: 220,
  preview: 580,
  attachList: 340,
  evidenceList: 360,
  lessonsList: 340
};

const COL_WIDTH_LIMITS = {
  sidebar: { min: 160, max: 360, var: "--w-sidebar" },
  preview: { min: 360, max: 900, var: "--w-preview" },
  attachList: { min: 240, max: 600, var: "--w-attach-list" },
  evidenceList: { min: 240, max: 600, var: "--w-evidence-list" },
  lessonsList: { min: 240, max: 600, var: "--w-lessons-list" }
};

function getValidColWidth(key, val) {
  const limits = COL_WIDTH_LIMITS[key];
  const def = DEFAULT_COL_WIDTHS[key];
  if (!limits) return def;
  if (typeof val !== "number" || isNaN(val) || !isFinite(val) || val <= 0) {
    return def;
  }
  return Math.max(limits.min, Math.min(limits.max, Math.round(val)));
}

function applyColumnWidths() {
  if (!appState.settings) return;
  if (!appState.settings.colWidths || typeof appState.settings.colWidths !== "object") {
    appState.settings.colWidths = {};
  }
  const root = document.documentElement;
  for (const [key, limits] of Object.entries(COL_WIDTH_LIMITS)) {
    const rawVal = appState.settings.colWidths[key];
    const validVal = getValidColWidth(key, rawVal);
    appState.settings.colWidths[key] = validVal;
    root.style.setProperty(limits.var, `${validVal}px`);
  }
  reclampMainContentWidth();
}

function reclampMainContentWidth() {
  const root = document.documentElement;
  const winW = window.innerWidth;
  if (!winW || winW <= 0) return;

  const curSidebar = getValidColWidth("sidebar", appState.settings?.colWidths?.sidebar);
  let curPreview = getValidColWidth("preview", appState.settings?.colWidths?.preview);

  const minMain = 320;
  const available = winW - minMain;
  if (curSidebar + curPreview > available) {
    let needed = (curSidebar + curPreview) - available;
    const canReducePreview = curPreview - COL_WIDTH_LIMITS.preview.min;
    const reducePreview = Math.min(needed, Math.max(0, canReducePreview));
    curPreview -= reducePreview;
    needed -= reducePreview;

    let newSidebar = curSidebar;
    if (needed > 0) {
      const canReduceSidebar = newSidebar - COL_WIDTH_LIMITS.sidebar.min;
      const reduceSidebar = Math.min(needed, Math.max(0, canReduceSidebar));
      newSidebar -= reduceSidebar;
    }
    root.style.setProperty("--w-preview", `${curPreview}px`);
    root.style.setProperty("--w-sidebar", `${newSidebar}px`);
  } else {
    root.style.setProperty("--w-preview", `${curPreview}px`);
    root.style.setProperty("--w-sidebar", `${curSidebar}px`);
  }
}

function initColumnResizers() {
  const resizers = document.querySelectorAll(".col-resizer");
  if (!resizers || resizers.length === 0) return;

  resizers.forEach((resizer) => {
    const varName = resizer.dataset.var;
    const targetKey = resizer.dataset.target;
    const side = resizer.dataset.side || "left";
    const limits = COL_WIDTH_LIMITS[targetKey];
    const defVal = DEFAULT_COL_WIDTHS[targetKey];
    if (!limits || !varName) return;

    let isDragging = false;
    let startX = 0;
    let startWidth = 0;
    let activePointerId = null;

    resizer.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      isDragging = true;
      activePointerId = e.pointerId;
      try {
        resizer.setPointerCapture(e.pointerId);
      } catch (_) {}

      resizer.classList.add("resizing");
      document.body.style.userSelect = "none";
      document.body.style.cursor = "col-resize";

      startX = e.clientX;
      const currentVal = appState.settings?.colWidths?.[targetKey] || defVal;
      startWidth = currentVal;
    });

    resizer.addEventListener("pointermove", (e) => {
      if (!isDragging) return;
      e.preventDefault();

      let zoomFactor = 1.0;
      const isInsideMain = resizer.closest(".main-content");
      if (isInsideMain) {
        if (typeof currentContentZoom === "number" && currentContentZoom > 0) {
          zoomFactor = currentContentZoom;
        } else {
          const zoomPct = appState.settings?.contentZoom || 1.0;
          zoomFactor = (typeof zoomPct === "number" && zoomPct > 0) ? zoomPct : 1.0;
        }
      }

      const dx = e.clientX - startX;
      const dxSign = (side === "right") ? -1 : 1;
      const unzoomedDx = (dx * dxSign) / zoomFactor;
      let newWidth = Math.round(startWidth + unzoomedDx);

      newWidth = Math.max(limits.min, Math.min(limits.max, newWidth));

      document.documentElement.style.setProperty(varName, `${newWidth}px`);
      if (appState.settings) {
        if (!appState.settings.colWidths) appState.settings.colWidths = {};
        appState.settings.colWidths[targetKey] = newWidth;
      }

      if (targetKey === "sidebar" || targetKey === "preview") {
        reclampMainContentWidth();
      }
    });

    const endDrag = (e) => {
      if (!isDragging) return;
      isDragging = false;
      resizer.classList.remove("resizing");
      document.body.style.userSelect = "";
      document.body.style.cursor = "";

      if (activePointerId !== null) {
        try {
          resizer.releasePointerCapture(activePointerId);
        } catch (_) {}
        activePointerId = null;
      }

      if (appState.settings) {
        if (!appState.settings.colWidths) appState.settings.colWidths = {};
        const finalVal = getValidColWidth(targetKey, appState.settings.colWidths[targetKey]);
        appState.settings.colWidths[targetKey] = finalVal;
        document.documentElement.style.setProperty(varName, `${finalVal}px`);
        onSessionDataChanged();
      }
    };

    resizer.addEventListener("pointerup", endDrag);
    resizer.addEventListener("pointercancel", endDrag);
    resizer.addEventListener("lostpointercapture", endDrag);

    // 더블클릭 시 기본값 복귀
    resizer.addEventListener("dblclick", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (appState.settings) {
        if (!appState.settings.colWidths) appState.settings.colWidths = {};
        appState.settings.colWidths[targetKey] = defVal;
        document.documentElement.style.setProperty(varName, `${defVal}px`);
        reclampMainContentWidth();
        onSessionDataChanged();
      }
    });
  });

  window.addEventListener("resize", () => {
    reclampMainContentWidth();
  });
}

if (typeof window !== "undefined") {
  window.initColumnResizers = initColumnResizers;
  window.applyColumnWidths = applyColumnWidths;
  window.reclampMainContentWidth = reclampMainContentWidth;
}

// ==========================================================================
// 탭 및 설정 관리
// ==========================================================================
function initTabs() {
  const navTabs = document.querySelectorAll(".nav-tab");
  const tabPanes = document.querySelectorAll(".tab-pane");

  navTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.tab;
      navTabs.forEach((t) => t.classList.remove("active"));
      tabPanes.forEach((p) => p.classList.remove("active"));

      tab.classList.add("active");
      const targetPane = document.getElementById(`tab-${target}`);
      if (targetPane) targetPane.classList.add("active");

      if (target === "lessons") {
        renderLessonsTab();
      }
    });
  });
}

// 설정 저장 핸들러
async function handleSaveSettings(e) {
  e.preventDefault();
  const saveMsg = document.getElementById("settings-save-msg");
  saveMsg.className = "msg-text";
  saveMsg.textContent = "저장 중...";

  appState.settings.siteName = document.getElementById("setting-siteName").value.trim();
  appState.settings.contractor = document.getElementById("setting-contractor").value.trim();
  appState.settings.educator = document.getElementById("setting-educator").value.trim();
  appState.settings.defaultPlace = document.getElementById("setting-defaultPlace").value.trim();

  // NW-17: 백업 설정값 저장
  const backupDirInput = document.getElementById("setting-backupDir");
  if (backupDirInput) appState.settings.backupDir = backupDirInput.value.trim();
  const autoBackupCheck = document.getElementById("check-auto-backup");
  if (autoBackupCheck) appState.settings.autoBackup = autoBackupCheck.checked;

  try {
    await tauriInvoke("save_state", { json: JSON.stringify(appState, null, 2) });
    saveMsg.className = "msg-text msg-success";
    saveMsg.textContent = "저장되었습니다.";
    setStatus("설정 저장 완료");
    renderAllPreviews();
    renderBackupListUI();
    setTimeout(() => {
      saveMsg.textContent = "";
    }, 2500);
  } catch (err) {
    console.error("설정 저장 실패:", err);
    saveMsg.className = "msg-text msg-error";
    saveMsg.textContent = "저장 실패: " + err;
    setStatus("설정 저장 실패", true);
  }
}

// 결재란 도장 이미지 이벤트
function initStampEvents() {
  const inputs = document.querySelectorAll(".file-input-stamp");
  inputs.forEach((input) => {
    input.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;

      const slot = input.dataset.slot;
      const previewEl = document.getElementById(`preview-${slot}`);

      try {
        const extMatch = file.name.match(/\.([0-9a-z]+)$/i);
        const ext = extMatch ? extMatch[1].toLowerCase() : "png";
        const safeName = `stamp_${slot}_${Date.now()}.${ext}`;

        const buffer = await file.arrayBuffer();
        const bytes = Array.from(new Uint8Array(buffer));

        if (appState.stamps[slot]) {
          try {
            await tauriInvoke("delete_image", { name: appState.stamps[slot] });
          } catch (delErr) { }
        }

        const savedName = await tauriInvoke("save_image", { name: safeName, bytes: bytes });
        appState.stamps[slot] = savedName;

        await tauriInvoke("save_state", { json: JSON.stringify(appState, null, 2) });
        renderImageBytes(previewEl, bytes, savedName);
        renderAllPreviews();
        setStatus(`[${slot}] 도장 이미지 등록 완료`);
      } catch (err) {
        alert("도장 이미지 등록 실패: " + err);
      } finally {
        input.value = "";
      }
    });
  });

  const deleteBtns = document.querySelectorAll(".btn-delete-stamp");
  deleteBtns.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const slot = btn.dataset.slot;
      const oldFile = appState.stamps[slot];
      if (!oldFile) return;

      if (!confirm(`[${slot}] 결재 도장 이미지를 삭제하시겠습니까?`)) return;

      try {
        await tauriInvoke("delete_image", { name: oldFile });
        appState.stamps[slot] = "";
        await tauriInvoke("save_state", { json: JSON.stringify(appState, null, 2) });

        const previewEl = document.getElementById(`preview-${slot}`);
        if (previewEl) previewEl.innerHTML = '<span class="empty-hint">미등록</span>';
        renderAllPreviews();
        setStatus(`[${slot}] 도장 이미지 삭제 완료`);
      } catch (err) {
        alert("삭제 실패: " + err);
      }
    });
  });
}

async function restoreStampPreviews() {
  const slots = ["charge", "safety", "director"];
  for (const slot of slots) {
    const fileName = appState.stamps[slot];
    const previewEl = document.getElementById(`preview-${slot}`);
    if (!previewEl) continue;

    if (fileName) {
      try {
        const bytes = await tauriInvoke("read_image", { name: fileName });
        renderImageBytes(previewEl, bytes, fileName);
      } catch (err) {
        previewEl.innerHTML = '<span class="empty-hint">로드 실패</span>';
      }
    } else {
      previewEl.innerHTML = '<span class="empty-hint">미등록</span>';
    }
  }
}

function renderImageBytes(container, bytes, altText) {
  const uint8 = new Uint8Array(bytes);
  const blob = new Blob([uint8]);
  const url = URL.createObjectURL(blob);
  container.innerHTML = "";
  const img = document.createElement("img");
  img.src = url;
  img.alt = altText || "결재 도장";
  img.onload = () => URL.revokeObjectURL(url);
  container.appendChild(img);
}

// ==========================================================================
// NW-3 / NW-32 첨부 서식 관리 (내장 + 추가) 및 서명/도장 오버레이 에디터
// ==========================================================================
let builtinAttachList = [];
let attachList = [];
let currentEditorAttachId = 1;
let selectedOverlayId = null;
const imageBlobUrlCache = new Map();
let isAddingCustomAttach = false;
let isRotatingAttach = false;

function rebuildAttachList() {
  const hiddenSet = new Set(Array.isArray(appState.hiddenAttachIds) ? appState.hiddenAttachIds : []);
  const overrides = (appState.attachOverrides && typeof appState.attachOverrides === "object") ? appState.attachOverrides : {};
  const visibleBuiltins = builtinAttachList
    .filter((b) => !hiddenSet.has(b.id))
    .map((b) => ({ ...b, isCustom: false, overrideFile: typeof overrides[String(b.id)] === "string" ? overrides[String(b.id)] : "" }));
  const customs = (Array.isArray(appState.customAttaches) ? appState.customAttaches : [])
    .map((c) => ({ ...c, isCustom: true }))
    .sort((a, b) => a.id - b.id);
  attachList = [...visibleBuiltins.sort((a, b) => a.id - b.id), ...customs];
}

// 3곳의 첨부 서식 이미지 src 단일 헬퍼
async function attachImageSrc(item) {
  if (!item || !item.file) return "";
  if (item.id >= 1001 || item.isCustom) {
    return await getImageBlobUrl(item.file);
  }
  const overrideFile = item.overrideFile || (appState.attachOverrides && appState.attachOverrides[String(item.id)]);
  if (overrideFile) {
    const ovUrl = await getImageBlobUrl(overrideFile);
    if (ovUrl) return ovUrl;
  }
  return `assets/attach/${item.file}`;
}

const overlayImageAspectCache = new Map();

function setAttachRotationButtonsDisabled(disabled) {
  [
    "btn-attach-rot-ccw",
    "btn-attach-rot-cw",
    "btn-attach-rot-180",
    "btn-attach-rot-restore",
    "btn-attach-group-rot-ccw",
    "btn-attach-group-rot-cw",
    "btn-attach-group-rot-180"
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.disabled = Boolean(disabled);
  });
}

function getAttachGroupMembers(item) {
  if (!item || (item.id < 1001 && !item.isCustom)) return [];
  const customs = attachList.filter((a) => a && (a.id >= 1001 || a.isCustom)).sort((a, b) => a.id - b.id);
  if (typeof item.group === "string" && item.group.trim()) {
    return customs.filter((a) => a.group === item.group);
  }
  const m = /^(.*) \(p\.(\d+)\)$/.exec(item.title || "");
  if (!m) return [item];
  const prefix = m[1];
  const candidates = customs.filter((a) => {
    if (typeof a.group === "string" && a.group.trim()) return false;
    const am = /^(.*) \(p\.(\d+)\)$/.exec(a.title || "");
    return Boolean(am && am[1] === prefix);
  });
  const idx = candidates.findIndex((a) => a.id === item.id);
  if (idx === -1) return [item];
  let start = idx;
  while (start > 0 && candidates[start - 1].id === candidates[start].id - 1) start--;
  let end = idx;
  while (end < candidates.length - 1 && candidates[end + 1].id === candidates[end].id + 1) end++;
  const run = candidates.slice(start, end + 1);
  return run.length >= 2 ? run : [item];
}

function mapOverlayThroughRotation(ov, hPct, xform, deg) {
  const { W, H, sx, sy, sw, sh, normDeg, rw, rh, scale, dx, dy, outW, outH } = xform;
  const safeW = (typeof ov.w === "number" && Number.isFinite(ov.w) && ov.w > 0) ? ov.w : 10;
  const safeH = (typeof hPct === "number" && Number.isFinite(hPct) && hPct > 0) ? hPct : 5;
  const ox = (typeof ov.x === "number" && Number.isFinite(ov.x)) ? ov.x : 0;
  const oy = (typeof ov.y === "number" && Number.isFinite(ov.y)) ? ov.y : 0;

  const cx = ((ox + safeW / 2) / 100) * W;
  const cy = ((oy + safeH / 2) / 100) * H;
  const u = cx - sx - sw / 2;
  const v = cy - sy - sh / 2;

  let u2 = u, v2 = v;
  if (normDeg === 90) {
    u2 = -v;
    v2 = u;
  } else if (normDeg === 180) {
    u2 = -u;
    v2 = -v;
  } else if (normDeg === 270) {
    u2 = v;
    v2 = -u;
  }

  const X = u2 + rw / 2;
  const Y = v2 + rh / 2;
  const cx2 = dx + X * scale;
  const cy2 = dy + Y * scale;

  const w2px = (safeW / 100) * W * scale;
  const h2px = (safeH / 100) * H * scale;
  const w2 = (w2px / outW) * 100;
  const x2 = ((cx2 - w2px / 2) / outW) * 100;
  const y2 = ((cy2 - h2px / 2) / outH) * 100;
  const oldRot = (typeof ov.rot === "number" && Number.isFinite(ov.rot)) ? ov.rot : 0;
  const rot2 = ((oldRot + deg) % 360 + 360) % 360;

  const round2 = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : 0);
  const next = {
    ...ov,
    x: round2(x2),
    y: round2(y2),
    w: round2(w2),
    rot: round2(rot2)
  };
  if (ov.type === "text") {
    const oldFs = clampTextFontSize(ov.fontSize);
    next.fontSize = clampTextFontSize(oldFs * (w2 / safeW));
  }
  return next;
}

async function getOverlayImageAspect(imageFile) {
  if (!imageFile) return null;
  if (overlayImageAspectCache.has(imageFile)) return overlayImageAspectCache.get(imageFile);
  const src = await getImageBlobUrl(imageFile);
  if (!src) return null;
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => {
      const nw = im.naturalWidth || im.width;
      const nh = im.naturalHeight || im.height;
      const ratio = (nw > 0 && nh > 0) ? (nh / nw) : null;
      if (ratio) overlayImageAspectCache.set(imageFile, ratio);
      resolve(ratio);
    };
    im.onerror = () => resolve(null);
    im.src = src;
  });
}

async function estimateOverlayHeightPct(ov, W, H) {
  const safeW = (typeof ov.w === "number" && Number.isFinite(ov.w) && ov.w > 0) ? ov.w : 10;
  if (ov.type === "text") {
    const container = document.getElementById("attach-canvas-overlays");
    const domEl = container ? container.querySelector(`.attach-overlay-item[data-id="${ov.id}"]`) : null;
    if (domEl && container && container.offsetHeight > 0 && domEl.offsetHeight > 0) {
      return (domEl.offsetHeight / container.offsetHeight) * 100;
    }
    const textStr = typeof ov.text === "string" ? ov.text : "";
    const lines = Math.max(1, textStr.split(/\r?\n/).length);
    const fs = clampTextFontSize(ov.fontSize);
    const fsPx = (fs / 100) * W;
    const estHPx = lines * fsPx * 1.4 + 12;
    return (estHPx / H) * 100;
  }
  const ratio = await getOverlayImageAspect(ov.imageFile);
  const wPx = (safeW / 100) * W;
  const hPx = ratio ? (wPx * ratio) : wPx;
  return (hPx / H) * 100;
}

async function transformOverlaysForRotatedPage(pageId, xform, deg) {
  let transformedCount = 0;
  for (const s of (appState.sessions || [])) {
    if (!s || !Array.isArray(s.attachOverlays)) continue;
    for (let i = 0; i < s.attachOverlays.length; i++) {
      const ov = s.attachOverlays[i];
      if (!ov || ov.page !== pageId) continue;
      const hPct = await estimateOverlayHeightPct(ov, xform.W, xform.H);
      s.attachOverlays[i] = mapOverlayThroughRotation(ov, hPct, xform, deg);
      transformedCount += 1;
    }
  }
  if (Array.isArray(appState.attachLayoutPresets)) {
    for (const preset of appState.attachLayoutPresets) {
      if (!preset || typeof preset !== "object" || !Array.isArray(preset.overlays)) continue;
      for (let i = 0; i < preset.overlays.length; i++) {
        const ov = preset.overlays[i];
        if (!ov || ov.page !== pageId) continue;
        const hPct = await estimateOverlayHeightPct(ov, xform.W, xform.H);
        preset.overlays[i] = mapOverlayThroughRotation(ov, hPct, xform, deg);
        transformedCount += 1;
      }
    }
  }
  return transformedCount;
}

function getAttachOverlayImpact(pageId) {
  let totalOverlays = 0;
  let affectedSessions = 0;
  for (const s of (appState.sessions || [])) {
    if (!s || !Array.isArray(s.attachOverlays)) continue;
    const cnt = s.attachOverlays.filter((o) => o && o.page === pageId).length;
    if (cnt > 0) {
      totalOverlays += cnt;
      affectedSessions += 1;
    }
  }
  return { totalOverlays, affectedSessions };
}

async function cleanupAttachPageOverlays(pageId) {
  for (const s of (appState.sessions || [])) {
    if (s && Array.isArray(s.attachOverlays)) {
      const hasSelected = s.attachOverlays.some((o) => o && o.page === pageId && o.id === selectedOverlayId);
      if (hasSelected) selectedOverlayId = null;
      s.attachOverlays = s.attachOverlays.filter((o) => !o || o.page !== pageId);
    }
  }
  if (Array.isArray(appState.attachLayoutPresets)) {
    for (const preset of appState.attachLayoutPresets) {
      if (!preset || typeof preset !== "object" || !Array.isArray(preset.overlays)) continue;
      const removedOvs = preset.overlays.filter((o) => o && o.page === pageId && o.type !== "text" && o.imageFile);
      for (const rov of removedOvs) {
        try { await tauriInvoke("delete_image", { name: rov.imageFile }); } catch (_) { }
      }
      preset.overlays = preset.overlays.filter((o) => !o || o.page !== pageId);
    }
  }
}

function bakeRotatedAttachPngBytes(srcUrl, deg) {
  return new Promise((resolve, reject) => {
    if (!srcUrl) {
      reject(new Error("원본 서식 이미지를 찾을 수 없습니다."));
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          reject(new Error("서식 이미지 크기를 읽을 수 없습니다."));
          return;
        }
        const srcCanvas = document.createElement("canvas");
        srcCanvas.width = w;
        srcCanvas.height = h;
        const sctx = srcCanvas.getContext("2d", { willReadFrequently: true });
        sctx.fillStyle = "#ffffff";
        sctx.fillRect(0, 0, w, h);
        sctx.drawImage(img, 0, 0, w, h);

        const data = sctx.getImageData(0, 0, w, h).data;
        let minX = w, minY = h, maxX = -1, maxY = -1;
        for (let y = 0; y < h; y++) {
          const rowOff = y * w * 4;
          for (let x = 0; x < w; x++) {
            const idx = rowOff + x * 4;
            if (data[idx + 3] > 20 && (data[idx] < 245 || data[idx + 1] < 245 || data[idx + 2] < 245)) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }

        let sx = 0, sy = 0, sw = w, sh = h;
        if (maxX >= minX && maxY >= minY) {
          const pad = 20;
          sx = Math.max(0, minX - pad);
          sy = Math.max(0, minY - pad);
          const ex = Math.min(w, maxX + 1 + pad);
          const ey = Math.min(h, maxY + 1 + pad);
          sw = Math.max(1, ex - sx);
          sh = Math.max(1, ey - sy);
        }

        const normDeg = ((deg % 360) + 360) % 360;
        const rw = (normDeg === 90 || normDeg === 270) ? sh : sw;
        const rh = (normDeg === 90 || normDeg === 270) ? sw : sh;

        const rotCanvas = document.createElement("canvas");
        rotCanvas.width = rw;
        rotCanvas.height = rh;
        const rctx = rotCanvas.getContext("2d", { alpha: false });
        rctx.fillStyle = "#ffffff";
        rctx.fillRect(0, 0, rw, rh);
        rctx.save();
        rctx.translate(rw / 2, rh / 2);
        rctx.rotate((normDeg * Math.PI) / 180);
        rctx.drawImage(srcCanvas, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);
        rctx.restore();

        const targetW = 1240;
        const targetH = 1754;
        const outCanvas = document.createElement("canvas");
        outCanvas.width = targetW;
        outCanvas.height = targetH;
        const octx = outCanvas.getContext("2d", { alpha: false });
        octx.fillStyle = "#ffffff";
        octx.fillRect(0, 0, targetW, targetH);

        const scale = Math.min(targetW / rw, targetH / rh);
        const drawW = Math.round(rw * scale);
        const drawH = Math.round(rh * scale);
        const dx = Math.round((targetW - drawW) / 2);
        const dy = Math.round((targetH - drawH) / 2);
        octx.drawImage(rotCanvas, dx, dy, drawW, drawH);

        outCanvas.toBlob(async (blob) => {
          if (!blob) {
            reject(new Error("회전 PNG 생성에 실패했습니다."));
            return;
          }
          const buf = await blob.arrayBuffer();
          resolve({
            bytes: new Uint8Array(buf),
            xform: { W: w, H: h, sx, sy, sw, sh, normDeg, rw, rh, scale, dx, dy, outW: targetW, outH: targetH }
          });
        }, "image/png");
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => {
      reject(new Error("서식 이미지를 불러올 수 없습니다."));
    };
    img.src = srcUrl;
  });
}

async function rotateAttachItemCore(itemId, deg) {
  const activeItem = attachList.find((a) => a.id === itemId);
  if (!activeItem) throw new Error("서식 항목을 찾을 수 없습니다.");

  let savedNewFile = "";
  try {
    const srcUrl = await attachImageSrc(activeItem);
    const { bytes: pngBytes, xform } = await bakeRotatedAttachPngBytes(srcUrl, deg);
    const safeName = `attach_rot_${activeItem.id}_${Date.now()}.png`;
    const savedName = await tauriInvoke("save_image", { name: safeName, bytes: Array.from(pngBytes) });
    savedNewFile = (typeof savedName === "string" && savedName) ? savedName : safeName;

    const isCustom = activeItem.id >= 1001 || activeItem.isCustom;
    let oldFile = "";
    if (isCustom) {
      const target = (appState.customAttaches || []).find((c) => c.id === activeItem.id);
      if (!target) throw new Error("추가 서식 정보를 찾을 수 없습니다.");
      oldFile = target.file;
      target.file = savedNewFile;
    } else {
      if (!appState.attachOverrides || typeof appState.attachOverrides !== "object") {
        appState.attachOverrides = {};
      }
      oldFile = appState.attachOverrides[String(activeItem.id)] || "";
      appState.attachOverrides[String(activeItem.id)] = savedNewFile;
    }

    if (oldFile && oldFile !== savedNewFile) {
      if (imageBlobUrlCache.has(oldFile)) {
        try { URL.revokeObjectURL(imageBlobUrlCache.get(oldFile)); } catch (_) { }
        imageBlobUrlCache.delete(oldFile);
      }
      try { await tauriInvoke("delete_image", { name: oldFile }); } catch (_) { }
    }

    const movedCount = await transformOverlaysForRotatedPage(activeItem.id, xform, deg);
    return { activeItem, movedCount };
  } catch (err) {
    if (savedNewFile) {
      try { await tauriInvoke("delete_image", { name: savedNewFile }); } catch (_) { }
    }
    throw err;
  }
}

async function rotateActiveAttachItem(deg) {
  if (isRotatingAttach) return;
  const activeItem = attachList.find((a) => a.id === currentEditorAttachId);
  if (!activeItem) return;

  isRotatingAttach = true;
  setAttachRotationButtonsDisabled(true);
  try {
    const { movedCount } = await rotateAttachItemCore(activeItem.id, deg);
    rebuildAttachList();
    renderAttachCardsList();
    await renderAttachEditor();
    onSessionDataChanged();
    const extraMsg = movedCount > 0 ? " (서명/도장 위치가 자동 조정되었습니다)" : "";
    setStatus(`"${activeItem.title}" 문서 방향을 회전했습니다.${extraMsg}`);
  } catch (err) {
    setStatus(`문서 회전 실패: ${err?.message || err}`, true);
  } finally {
    isRotatingAttach = false;
    setAttachRotationButtonsDisabled(false);
  }
}

async function rotateAttachGroup(deg) {
  if (isRotatingAttach) return;
  const activeItem = attachList.find((a) => a.id === currentEditorAttachId);
  const members = getAttachGroupMembers(activeItem);
  if (members.length < 2) return;

  const ok = confirm(`PDF 전체 ${members.length}쪽을 회전합니다(서명/도장은 위치가 자동 조정됩니다). 계속할까요?`);
  if (!ok) return;

  isRotatingAttach = true;
  setAttachRotationButtonsDisabled(true);
  let doneCount = 0;
  try {
    for (const member of members) {
      await rotateAttachItemCore(member.id, deg);
      doneCount += 1;
    }
    rebuildAttachList();
    renderAttachCardsList();
    await renderAttachEditor();
    onSessionDataChanged();
    setStatus(`PDF 전체 ${members.length}쪽을 회전했습니다.`);
  } catch (err) {
    rebuildAttachList();
    renderAttachCardsList();
    await renderAttachEditor();
    onSessionDataChanged();
    setStatus(`${members.length}쪽 중 ${doneCount}쪽 완료, 실패: ${err?.message || err}`, true);
  } finally {
    isRotatingAttach = false;
    setAttachRotationButtonsDisabled(false);
  }
}

async function restoreActiveBuiltinAttachDirection() {
  if (isRotatingAttach) return;
  const activeItem = attachList.find((a) => a.id === currentEditorAttachId);
  if (!activeItem || activeItem.id >= 1001 || activeItem.isCustom) return;
  const oldFile = appState.attachOverrides && appState.attachOverrides[String(activeItem.id)];
  if (!oldFile) return;

  const impact = getAttachOverlayImpact(activeItem.id);
  if (impact.totalOverlays > 0) {
    const ok = confirm(`이 서식에 배치된 서명/도장·글상자 ${impact.totalOverlays}개(회차 ${impact.affectedSessions}개)는 회전하면 위치가 맞지 않아 삭제됩니다. 계속할까요?`);
    if (!ok) return;
  }

  isRotatingAttach = true;
  setAttachRotationButtonsDisabled(true);
  try {
    delete appState.attachOverrides[String(activeItem.id)];
    if (imageBlobUrlCache.has(oldFile)) {
      try { URL.revokeObjectURL(imageBlobUrlCache.get(oldFile)); } catch (_) { }
      imageBlobUrlCache.delete(oldFile);
    }
    try { await tauriInvoke("delete_image", { name: oldFile }); } catch (_) { }

    await cleanupAttachPageOverlays(activeItem.id);
    rebuildAttachList();
    renderAttachCardsList();
    await renderAttachEditor();
    onSessionDataChanged();
    setStatus(`"${activeItem.title}" 문서를 원본 방향으로 복원했습니다.`);
  } catch (err) {
    setStatus(`원본 복원 실패: ${err?.message || err}`, true);
  } finally {
    isRotatingAttach = false;
    setAttachRotationButtonsDisabled(false);
  }
}

function sanitizeAttachTitle(rawName, fallback) {
  const base = String(rawName || "").replace(/\.[^/.]+$/, "").trim();
  const cleaned = base.replace(/[\r\n\t]+/g, " ").trim().slice(0, 60);
  return cleaned || fallback || "추가 서식";
}

// 이미지 파일을 A4 세로 캔버스(1240x1754, 흰 배경)에 비율 유지 contain 정규화
function normalizeImageToA4PngBytes(file) {
  return new Promise((resolve, reject) => {
    if (!file || file.size <= 0) {
      reject(new Error("빈 파일(0바이트)은 추가할 수 없습니다."));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        URL.revokeObjectURL(url);
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          reject(new Error("이미지 크기를 읽을 수 없습니다."));
          return;
        }
        const targetW = 1240;
        const targetH = 1754;
        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d", { alpha: false });
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetW, targetH);

        const scale = (w > h) ? Math.min(targetW / h, targetH / w) : Math.min(targetW / w, targetH / h);
        const drawW = Math.round(w * scale);
        const drawH = Math.round(h * scale);
        if (w > h) {
          ctx.save();
          ctx.translate(targetW / 2, targetH / 2);
          ctx.rotate(Math.PI / 2);
          ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
          ctx.restore();
        } else {
          const dx = Math.round((targetW - drawW) / 2);
          const dy = Math.round((targetH - drawH) / 2);
          ctx.drawImage(img, dx, dy, drawW, drawH);
        }

        canvas.toBlob(async (blob) => {
          if (!blob) {
            reject(new Error("PNG 변환에 실패했습니다."));
            return;
          }
          const buf = await blob.arrayBuffer();
          resolve(new Uint8Array(buf));
        }, "image/png");
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("지원하지 않거나 손상된 이미지 파일입니다."));
    };
    img.src = url;
  });
}

// PDF 파일을 페이지별 A4(1240x1754) PNG 바이트 배열로 변환 (최대 20쪽)
async function renderPdfToAttachPages(file) {
  if (!file || file.size <= 0) {
    throw new Error("빈 PDF 파일(0바이트)은 추가할 수 없습니다.");
  }
  const pdfjs = await ensurePdfJsLoaded();
  const arrayBuffer = await file.arrayBuffer();
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(arrayBuffer), cMapPacked: true }).promise;
  } catch (err) {
    throw new Error(`PDF 문서를 열 수 없습니다: ${err?.message || err}`);
  }
  const totalPages = doc.numPages || 0;
  if (totalPages <= 0) {
    throw new Error("PDF에 페이지가 없습니다.");
  }
  let maxPages = totalPages;
  if (totalPages > 20) {
    if (!confirm(`PDF가 ${totalPages}쪽입니다. 최대 20쪽까지만 추가할 수 있습니다. 처음 20쪽만 추가하시겠습니까?`)) {
      return [];
    }
    maxPages = 20;
  }

  const targetW = 1240;
  const targetH = 1754;
  const results = [];
  for (let p = 1; p <= maxPages; p++) {
    const page = await doc.getPage(p);
    const vp1 = page.getViewport({ scale: 1.0 });
    const rot = vp1.width > vp1.height ? ((page.rotate || 0) + 90) % 360 : null;
    const vpBase = rot !== null ? page.getViewport({ scale: 1.0, rotation: rot }) : vp1;
    const scale = Math.min(targetW / vpBase.width, targetH / vpBase.height);
    const vp = rot !== null ? page.getViewport({ scale, rotation: rot }) : page.getViewport({ scale });

    const rc = document.createElement("canvas");
    rc.width = Math.round(vp.width);
    rc.height = Math.round(vp.height);
    const rctx = rc.getContext("2d", { alpha: false });
    rctx.fillStyle = "#ffffff";
    rctx.fillRect(0, 0, rc.width, rc.height);
    await page.render({ canvasContext: rctx, viewport: vp }).promise;

    const a4 = document.createElement("canvas");
    a4.width = targetW;
    a4.height = targetH;
    const actx = a4.getContext("2d", { alpha: false });
    actx.fillStyle = "#ffffff";
    actx.fillRect(0, 0, targetW, targetH);
    const dx = Math.round((targetW - rc.width) / 2);
    const dy = Math.round((targetH - rc.height) / 2);
    actx.drawImage(rc, dx, dy);

    const blob = await new Promise((res) => a4.toBlob(res, "image/png"));
    if (!blob) throw new Error(`PDF ${p}쪽 PNG 변환 실패`);
    const buf = await blob.arrayBuffer();
    results.push({ pageNum: p, totalPages: maxPages, bytes: new Uint8Array(buf) });
  }
  return results;
}

async function handleAddCustomAttachFiles(fileList) {
  if (!fileList || fileList.length === 0) return;
  if (isAddingCustomAttach) return;
  isAddingCustomAttach = true;
  const addBtn = document.getElementById("btn-add-attach-form");
  if (addBtn) addBtn.disabled = true;

  const newlySavedFiles = [];
  const addedItems = [];
  try {
    if (!Array.isArray(appState.customAttaches)) appState.customAttaches = [];
    if (!Number.isInteger(appState.nextCustomAttachId) || appState.nextCustomAttachId < 1001) {
      appState.nextCustomAttachId = 1001;
    }

    for (const file of Array.from(fileList)) {
      const nameLower = (file.name || "").toLowerCase();
      const isPdf = file.type === "application/pdf" || nameLower.endsWith(".pdf");
      const isImg = (file.type && file.type.startsWith("image/")) || /\.(png|jpe?g|webp)$/i.test(nameLower);
      if (!isPdf && !isImg) {
        throw new Error(`지원하지 않는 파일 형식입니다: ${file.name} (PNG/JPG/WEBP/PDF만 가능)`);
      }

      if (isPdf) {
        setStatus(`PDF 서식 변환 중... (${file.name})`);
        const pages = await renderPdfToAttachPages(file);
        const baseTitle = sanitizeAttachTitle(file.name, "PDF 서식");
        const pdfGroupId = pages.length > 1 ? `g_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` : "";
        for (const pg of pages) {
          const newId = appState.nextCustomAttachId++;
          const safeFile = `custom_attach_${newId}_${Date.now()}.png`;
          const savedName = await tauriInvoke("save_image", { name: safeFile, bytes: Array.from(pg.bytes) });
          const actualName = (typeof savedName === "string" && savedName) ? savedName : safeFile;
          newlySavedFiles.push(actualName);
          const title = pages.length > 1 ? `${baseTitle.slice(0, 50)} (p.${pg.pageNum})` : baseTitle;
          const entry = { id: newId, file: actualName, title };
          if (pdfGroupId) entry.group = pdfGroupId;
          addedItems.push(entry);
        }
      } else {
        setStatus(`이미지 서식 정규화 중... (${file.name})`);
        const pngBytes = await normalizeImageToA4PngBytes(file);
        const newId = appState.nextCustomAttachId++;
        const safeFile = `custom_attach_${newId}_${Date.now()}.png`;
        const savedName = await tauriInvoke("save_image", { name: safeFile, bytes: Array.from(pngBytes) });
        const actualName = (typeof savedName === "string" && savedName) ? savedName : safeFile;
        newlySavedFiles.push(actualName);
        addedItems.push({ id: newId, file: actualName, title: sanitizeAttachTitle(file.name, `추가 서식 ${newId}`) });
      }
    }

    if (addedItems.length > 0) {
      appState.customAttaches.push(...addedItems);
      rebuildAttachList();
      currentEditorAttachId = addedItems[0].id;
      selectedOverlayId = null;
      renderAttachCardsList();
      await renderAttachEditor();
      onSessionDataChanged();
      setStatus(`첨부 서식 ${addedItems.length}건 추가 완료`);
    }
  } catch (err) {
    // 실패 시 부분 저장 파일 롤백
    for (const sf of newlySavedFiles) {
      try { await tauriInvoke("delete_image", { name: sf }); } catch (_) { }
    }
    alert(`서식 추가 실패: ${err.message || err}`);
    setStatus("서식 추가 실패");
  } finally {
    isAddingCustomAttach = false;
    if (addBtn) addBtn.disabled = false;
  }
}

async function handleRemoveAttachItem(item) {
  if (!item) return;
  if (item.id < 1001 && !item.isCustom) {
    if (!confirm(`"${item.title}" 기본 서식을 목록에서 숨기시겠습니까?\n(목록 하단의 '숨긴 기본 서식 복원' 버튼으로 언제든 되돌릴 수 있습니다.)`)) {
      return;
    }
    if (!Array.isArray(appState.hiddenAttachIds)) appState.hiddenAttachIds = [];
    if (!appState.hiddenAttachIds.includes(item.id)) {
      appState.hiddenAttachIds.push(item.id);
    }
  } else {
    const affectedCount = (appState.sessions || []).filter((s) =>
      (Array.isArray(s.selectedAttaches) && s.selectedAttaches.includes(item.id)) ||
      (Array.isArray(s.attachOverlays) && s.attachOverlays.some((o) => o.page === item.id))
    ).length;
    const msg = affectedCount > 0
      ? `"${item.title}" 서식을 완전히 삭제하시겠습니까?\n(현재 ${affectedCount}개 교육 회차에서 이 서식 또는 서명 배치를 참조 중이며 함께 정리됩니다.)`
      : `"${item.title}" 서식을 완전히 삭제하시겠습니까?`;
    if (!confirm(msg)) return;

    try {
      await tauriInvoke("delete_image", { name: item.file });
    } catch (err) {
      console.warn("[NW-32] 서식 이미지 삭제 경고(데이터는 정리):", err);
    }
    if (imageBlobUrlCache.has(item.file)) {
      try { URL.revokeObjectURL(imageBlobUrlCache.get(item.file)); } catch (_) { }
      imageBlobUrlCache.delete(item.file);
    }
    appState.customAttaches = (appState.customAttaches || []).filter((c) => c.id !== item.id);
    (appState.sessions || []).forEach((s) => {
      if (Array.isArray(s.selectedAttaches)) {
        s.selectedAttaches = s.selectedAttaches.filter((id) => id !== item.id);
      }
      if (Array.isArray(s.attachOverlays)) {
        s.attachOverlays = s.attachOverlays.filter((o) => o.page !== item.id);
      }
    });
    // NW-34: 프리셋 내 해당 서식 항목 및 전용 도장 이미지 파일 정리
    if (Array.isArray(appState.attachLayoutPresets)) {
      for (const preset of appState.attachLayoutPresets) {
        if (!preset || typeof preset !== "object") continue;
        if (Array.isArray(preset.overlays)) {
          const removedOvs = preset.overlays.filter((o) => o && o.page === item.id && o.type !== "text" && o.imageFile);
          for (const rov of removedOvs) {
            try { await tauriInvoke("delete_image", { name: rov.imageFile }); } catch (_) {}
          }
          preset.overlays = preset.overlays.filter((o) => !o || o.page !== item.id);
        }
        if (Array.isArray(preset.selectedAttaches)) {
          preset.selectedAttaches = preset.selectedAttaches.filter((id) => id !== item.id);
        }
      }
    }
  }

  rebuildAttachList();
  if (!attachList.some((a) => a.id === currentEditorAttachId)) {
    currentEditorAttachId = attachList.length > 0 ? attachList[0].id : null;
    selectedOverlayId = null;
  }
  renderAttachCardsList();
  await renderAttachEditor();
  onSessionDataChanged();
}

async function getImageBlobUrl(fileName) {
  if (!fileName) return "";
  if (fileName.startsWith("data:") || fileName.startsWith("blob:")) return fileName;
  if (window.__MOCK_IMAGES__ && window.__MOCK_IMAGES__[fileName]) {
    return window.__MOCK_IMAGES__[fileName];
  }
  if (imageBlobUrlCache.has(fileName)) return imageBlobUrlCache.get(fileName);

  try {
    const bytes = await tauriInvoke("read_image", { name: fileName });
    const blob = new Blob([new Uint8Array(bytes)]);
    const url = URL.createObjectURL(blob);
    imageBlobUrlCache.set(fileName, url);
    return url;
  } catch (err) {
    try {
      const res = await fetch(`assets/sample/${fileName}`);
      if (res.ok) {
        const buf = await res.arrayBuffer();
        const url = URL.createObjectURL(new Blob([buf]));
        imageBlobUrlCache.set(fileName, url);
        return url;
      }
    } catch (_) { }
    console.warn("[getImageBlobUrl] 로드 실패:", fileName, err);
    return "";
  }
}

// 첨부 자산 인덱스 로드
async function loadAttachIndex() {
  try {
    const res = await fetch("assets/attach/index.json");
    if (!res.ok) throw new Error("assets/attach/index.json 로드 실패");
    builtinAttachList = await res.json();
    rebuildAttachList();
    if (!attachList.some((a) => a.id === currentEditorAttachId)) {
      currentEditorAttachId = attachList.length > 0 ? attachList[0].id : null;
    }
    renderAttachCardsList();
    await renderAttachEditor();
  } catch (err) {
    console.error("첨부 목록 로드 실패:", err);
  }
}

// 첨부 카드 목록 렌더링 (내장 + 추가)
function renderAttachCardsList() {
  const container = document.getElementById("attach-cards-list");
  if (!container) return;

  const listTitle = document.getElementById("attach-list-title");
  if (listTitle) {
    listTitle.textContent = `첨부 문서 목록 (${attachList.length}종)`;
  }

  const restoreBar = document.getElementById("attach-restore-bar");
  const restoreBtn = document.getElementById("btn-restore-hidden-attaches");
  const hiddenCount = Array.isArray(appState.hiddenAttachIds) ? appState.hiddenAttachIds.length : 0;
  if (restoreBar && restoreBtn) {
    if (hiddenCount > 0) {
      restoreBar.style.display = "block";
      restoreBtn.textContent = `숨긴 기본 서식 ${hiddenCount}개 복원`;
    } else {
      restoreBar.style.display = "none";
    }
  }

  const session = getCurrentSession();
  if (!Array.isArray(session.selectedAttaches)) session.selectedAttaches = [];

  container.innerHTML = "";
  if (attachList.length === 0) {
    container.innerHTML = `<div class="attach-empty-state">표시할 첨부 서식이 없습니다.<br>상단 <strong>+ 서식 추가</strong>로 새 서식을 넣거나 숨긴 기본 서식을 복원하세요.</div>`;
    updateAttachSummaryBadge();
    return;
  }

  attachList.forEach((item) => {
    const isChecked = session.selectedAttaches.includes(item.id);
    const isActive = (item.id === currentEditorAttachId);
    const isCustom = item.id >= 1001 || item.isCustom;

    const card = document.createElement("div");
    card.className = `attach-card ${isActive ? "active-editor-card" : ""}`;
    card.dataset.id = item.id;

    card.innerHTML = `
      <div class="attach-card-thumb-wrap">
        <img class="attach-card-thumb" src="" alt="${escapeHtml(item.title)}" loading="lazy">
      </div>
      <div class="attach-card-info">
        <div class="attach-card-num-title">
          <span class="attach-card-badge">${isCustom ? "추가" : `${item.id}번`}</span>
          <div class="attach-card-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
          <div class="attach-card-actions no-print">
            ${isCustom ? `<button type="button" class="btn-attach-action btn-attach-rename" title="이름 변경">✏</button>` : ""}
            <button type="button" class="btn-attach-action btn-attach-remove" title="${isCustom ? "서식 삭제" : "목록에서 숨김"}">🗑</button>
          </div>
        </div>
        <label class="attach-check-label">
          <input type="checkbox" class="attach-checkbox" data-id="${item.id}" ${isChecked ? "checked" : ""}>
          <span>출력 포함</span>
        </label>
      </div>
    `;

    const thumbImg = card.querySelector(".attach-card-thumb");
    if (thumbImg) {
      attachImageSrc(item).then((src) => {
        if (src) thumbImg.src = src;
      });
    }

    // 체크박스 클릭
    const checkbox = card.querySelector(".attach-checkbox");
    checkbox.addEventListener("change", (e) => {
      e.stopPropagation();
      const id = item.id;
      if (checkbox.checked) {
        if (!session.selectedAttaches.includes(id)) {
          session.selectedAttaches.push(id);
          session.selectedAttaches.sort((a, b) => a - b);
        }
      } else {
        session.selectedAttaches = session.selectedAttaches.filter((x) => x !== id);
      }
      updateAttachSummaryBadge();
      onSessionDataChanged();
    });

    // 이름 변경 (추가 서식 전용: 버튼 또는 더블클릭)
    if (isCustom) {
      const startRename = (e) => {
        if (e) e.stopPropagation();
        const titleEl = card.querySelector(".attach-card-title");
        if (!titleEl || titleEl.querySelector("input")) return;
        const input = document.createElement("input");
        input.type = "text";
        input.className = "attach-card-title-input";
        input.maxLength = 60;
        input.value = item.title;
        titleEl.textContent = "";
        titleEl.appendChild(input);
        input.focus();
        input.select();

        let committed = false;
        const commitRename = async () => {
          if (committed) return;
          committed = true;
          const nextTitle = input.value.trim().slice(0, 60);
          if (nextTitle && nextTitle !== item.title) {
            const target = (appState.customAttaches || []).find((c) => c.id === item.id);
            if (target) target.title = nextTitle;
            item.title = nextTitle;
            onSessionDataChanged();
          }
          renderAttachCardsList();
          await renderAttachEditor();
        };
        input.addEventListener("click", (ev) => ev.stopPropagation());
        input.addEventListener("blur", commitRename);
        input.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            input.blur();
          } else if (ev.key === "Escape") {
            committed = true;
            renderAttachCardsList();
          }
        });
      };
      const btnRename = card.querySelector(".btn-attach-rename");
      if (btnRename) btnRename.addEventListener("click", startRename);
      const titleDiv = card.querySelector(".attach-card-title");
      if (titleDiv) titleDiv.addEventListener("dblclick", startRename);
    }

    // 숨김/삭제 버튼
    const btnRemove = card.querySelector(".btn-attach-remove");
    if (btnRemove) {
      btnRemove.addEventListener("click", async (e) => {
        e.stopPropagation();
        await handleRemoveAttachItem(item);
      });
    }

    // 카드 본문 클릭 -> 에디터 대상 변경
    card.addEventListener("click", async () => {
      if (currentEditorAttachId !== item.id) {
        currentEditorAttachId = item.id;
        selectedOverlayId = null;
        renderAttachCardsList();
        await renderAttachEditor();
      }
    });

    container.appendChild(card);
  });

  updateAttachSummaryBadge();
}

// 선택된 첨부 요약 뱃지 갱신
function updateAttachSummaryBadge() {
  const badge = document.getElementById("attach-summary-badge");
  if (!badge) return;
  const session = getCurrentSession();
  const visibleIds = new Set(attachList.map((a) => a.id));
  const count = (session.selectedAttaches || []).filter((id) => visibleIds.has(id)).length;
  badge.textContent = `선택: ${count} / ${attachList.length}장`;
  badge.className = count > 0 ? "badge-info" : "badge-warning";
}

// 우측 대형 서명/도장 편집기 렌더링 (NW-5: rot 지원)
async function renderAttachEditor() {
  const badge = document.getElementById("editor-page-badge");
  const title = document.getElementById("editor-page-title");
  const canvasBg = document.getElementById("attach-canvas-bg");
  const overlaysContainer = document.getElementById("attach-canvas-overlays");
  const selControls = document.getElementById("overlay-selected-controls");
  const multiplyCheck = document.getElementById("check-overlay-multiply");

  let activeItem = attachList.find((a) => a.id === currentEditorAttachId);
  if (!activeItem && attachList.length > 0) {
    activeItem = attachList[0];
    currentEditorAttachId = activeItem.id;
  }
  if (!activeItem) {
    if (badge) badge.textContent = "서식 없음";
    if (title) title.textContent = "서식을 추가하거나 기본 서식을 복원하세요";
    if (canvasBg) canvasBg.removeAttribute("src");
    if (overlaysContainer) overlaysContainer.innerHTML = "";
    syncOverlayControlsUI(null);
    return;
  }

  const isCustom = activeItem.id >= 1001 || activeItem.isCustom;
  if (badge) badge.textContent = isCustom ? "추가 서식 편집 중" : `${activeItem.id}번 문서 편집 중`;
  if (title) title.textContent = activeItem.title;
  const restoreRotBtn = document.getElementById("btn-attach-rot-restore");
  if (restoreRotBtn) {
    const hasOverride = !isCustom && Boolean(appState.attachOverrides && appState.attachOverrides[String(activeItem.id)]);
    restoreRotBtn.style.display = hasOverride ? "inline-flex" : "none";
  }
  const groupRotWrap = document.getElementById("attach-group-rot-wrap");
  if (groupRotWrap) {
    const groupMembers = getAttachGroupMembers(activeItem);
    if (groupMembers.length >= 2) {
      groupRotWrap.style.display = "inline-flex";
      const lbl = document.getElementById("label-attach-group-rot");
      if (lbl) lbl.textContent = `PDF 전체(${groupMembers.length}쪽):`;
    } else {
      groupRotWrap.style.display = "none";
    }
  }
  if (canvasBg) {
    const bgSrc = await attachImageSrc(activeItem);
    canvasBg.src = bgSrc;
  }

  const session = getCurrentSession();
  if (!Array.isArray(session.attachOverlays)) session.attachOverlays = [];

  const pageOverlays = session.attachOverlays.filter((o) => o.page === activeItem.id);
  const selectedOverlay = pageOverlays.find((o) => o.id === selectedOverlayId);

  syncOverlayControlsUI(selectedOverlay);

  if (!overlaysContainer) return;
  overlaysContainer.innerHTML = "";

  for (const ov of pageOverlays) {
    const isSelected = (ov.id === selectedOverlayId);
    if (ov.type === "text") {
      const el = document.createElement("div");
      el.className = `attach-overlay-item attach-text-overlay ${isSelected ? "selected" : ""}`;
      el.dataset.id = ov.id;
      applyOverlayBoxGeometry(el, ov);
      applyTextOverlayPresentation(el, ov, "attach-text-content");
      const handle = document.createElement("div");
      handle.className = "overlay-resize-handle";
      el.appendChild(handle);
      el.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        const ta = document.getElementById("input-overlay-text");
        if (ta) {
          ta.focus();
          ta.select();
        }
      });
      attachOverlayItemEvents(el, ov, session);
      overlaysContainer.appendChild(el);
    } else {
      const imgUrl = await getImageBlobUrl(ov.imageFile);
      if (!imgUrl) continue;

      const el = document.createElement("div");
      el.className = `attach-overlay-item ${isSelected ? "selected" : ""}`;
      el.dataset.id = ov.id;
      applyOverlayBoxGeometry(el, ov);
      if (ov.multiply !== false) {
        el.style.mixBlendMode = "multiply";
      }

      el.innerHTML = `
        <img src="${imgUrl}" alt="서명/도장">
        <div class="overlay-resize-handle"></div>
      `;

      attachOverlayItemEvents(el, ov, session);
      overlaysContainer.appendChild(el);
    }
  }
}

// NW-33: 오버레이 공통 좌표/크기/회전 및 글상자 스타일 적용 헬퍼
function clampTextFontSize(val) {
  const n = typeof val === "number" ? val : parseFloat(val);
  if (!Number.isFinite(n)) return 1.8;
  return Math.round(Math.max(0.8, Math.min(6.0, n)) * 10) / 10;
}

function normalizeTextAlign(align) {
  return align === "center" || align === "right" ? align : "left";
}

function applyOverlayBoxGeometry(el, ov) {
  el.style.left = `${ov.x}%`;
  el.style.top = `${ov.y}%`;
  el.style.width = `${ov.w}%`;
  const rot = (typeof ov.rot === "number" && !isNaN(ov.rot)) ? ov.rot : 0;
  el.style.transform = `rotate(${rot}deg)`;
  el.style.transformOrigin = "center";
}

function applyTextOverlayPresentation(el, ov, contentClass) {
  const fs = clampTextFontSize(ov.fontSize);
  const align = normalizeTextAlign(ov.align);
  const textVal = typeof ov.text === "string" ? ov.text : "";
  el.style.fontSize = `${fs}cqw`;
  el.style.textAlign = align;
  el.classList.toggle("is-empty-text", textVal.trim().length === 0);

  let contentEl = el.querySelector(`.${contentClass}`);
  if (!contentEl) {
    contentEl = document.createElement("div");
    contentEl.className = contentClass;
    el.prepend(contentEl);
  }
  contentEl.textContent = textVal;
}

function syncOverlayControlsUI(ov) {
  const selControls = document.getElementById("overlay-selected-controls");
  const textControls = document.getElementById("text-overlay-controls");
  const wrapMul = document.getElementById("wrap-overlay-multiply");
  const multiplyCheck = document.getElementById("check-overlay-multiply");

  if (!ov) {
    if (selControls) selControls.classList.add("is-idle");
    if (textControls) textControls.classList.add("is-idle");
    if (wrapMul) wrapMul.classList.add("is-idle");
    return;
  }
  if (selControls) selControls.classList.remove("is-idle");
  syncRotationControlsUI(ov.rot || 0);

  if (ov.type === "text") {
    if (wrapMul) wrapMul.classList.add("is-idle");
    if (textControls) textControls.classList.remove("is-idle");
    const ta = document.getElementById("input-overlay-text");
    if (ta && document.activeElement !== ta) {
      ta.value = typeof ov.text === "string" ? ov.text : "";
    }
    const fs = clampTextFontSize(ov.fontSize);
    const sliderFs = document.getElementById("slider-text-font-size");
    const labelFs = document.getElementById("label-text-font-size");
    if (sliderFs) sliderFs.value = fs;
    if (labelFs) labelFs.textContent = `${fs.toFixed(1)}%`;

    const align = normalizeTextAlign(ov.align);
    document.querySelectorAll(".btn-text-align").forEach((b) => {
      b.classList.toggle("active", b.dataset.align === align);
    });
  } else {
    if (wrapMul) wrapMul.classList.remove("is-idle");
    if (textControls) textControls.classList.add("is-idle");
    if (multiplyCheck) multiplyCheck.checked = (ov.multiply !== false);
  }
}

// 회전 UI 컨트롤 동기화 헬퍼 (NW-5)
function syncRotationControlsUI(rot) {
  const normRot = ((rot % 360) + 360) % 360;
  const labelRot = document.getElementById("label-rot-val");
  const sliderRot = document.getElementById("slider-overlay-rot");

  if (labelRot) labelRot.textContent = `${normRot}°`;

  if (sliderRot) {
    let nearest90 = Math.round(normRot / 90) * 90;
    let diff = normRot - nearest90;
    if (diff > 180) diff -= 360;
    if (diff < -180) diff += 360;
    sliderRot.value = Math.max(-45, Math.min(45, diff));
  }
}

// NW-23: 드래그·리사이즈·회전 중 미리보기 시트의 오버레이 요소 실시간 동기화 (rAF 1프레임 1회 제한)
let syncOverlayRafId = null;
let pendingSyncOv = null;

function syncOverlayToPreview(ov) {
  if (!ov || !ov.id) return;
  pendingSyncOv = ov;
  if (syncOverlayRafId !== null) return;
  syncOverlayRafId = requestAnimationFrame(() => {
    syncOverlayRafId = null;
    const targetOv = pendingSyncOv;
    if (!targetOv || !targetOv.id) return;
    const sheetItems = document.querySelectorAll(`.sheet-overlay-item[data-ov-id="${targetOv.id}"]`);
    if (!sheetItems || sheetItems.length === 0) return;
    sheetItems.forEach((shEl) => {
      applyOverlayBoxGeometry(shEl, targetOv);
      if (targetOv.type === "text") {
        applyTextOverlayPresentation(shEl, targetOv, "sheet-text-content");
      }
    });
  });
}

// 오버레이 드래그 및 모서리 리사이즈 이벤트 바인딩 (NW-5: 회전 상태 리사이즈 방어, NW-23: 실시간 동기화)
function attachOverlayItemEvents(el, ov, session) {
  const handle = el.querySelector(".overlay-resize-handle");

  const selectWithoutDetach = () => {
    if (selectedOverlayId === ov.id) return;
    selectedOverlayId = ov.id;
    document.querySelectorAll(".attach-overlay-item.selected").forEach((item) => item.classList.remove("selected"));
    el.classList.add("selected");
    syncOverlayControlsUI(ov);
  };

  // 드래그 이동 (스크린 delta 기준 유지하여 회전 각도에 관계없이 마우스와 1:1 자연스러운 이동)
  el.addEventListener("mousedown", (e) => {
    if (e.target === handle) return;

    e.preventDefault();
    e.stopPropagation();

    // NW-23: DOM을 재생성(detach)하지 않고 선택 상태만 동기 갱신
    selectWithoutDetach();

    const canvas = document.getElementById("attach-editor-canvas");
    if (!canvas) return;
    const canvasRect = canvas.getBoundingClientRect();

    const startMouseX = e.clientX;
    const startMouseY = e.clientY;
    const startXPercent = ov.x;
    const startYPercent = ov.y;

    const onMouseMove = (moveEvent) => {
      const dxPx = moveEvent.clientX - startMouseX;
      const dyPx = moveEvent.clientY - startMouseY;
      const dxPercent = (dxPx / canvasRect.width) * 100;
      const dyPercent = (dyPx / canvasRect.height) * 100;

      ov.x = Math.max(0, Math.min(95, parseFloat((startXPercent + dxPercent).toFixed(2))));
      ov.y = Math.max(0, Math.min(95, parseFloat((startYPercent + dyPercent).toFixed(2))));

      const activeEl = el.isConnected ? el : document.querySelector(`.attach-overlay-item[data-id="${ov.id}"]`);
      if (activeEl) {
        activeEl.style.left = `${ov.x}%`;
        activeEl.style.top = `${ov.y}%`;
      }
      syncOverlayToPreview(ov);
    };

    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("blur", onMouseUp);
      onSessionDataChanged();
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("blur", onMouseUp);
  });

  // 리사이즈 핸들 드래그 (중심점 거리 기반 리사이즈: 0°/90°/180°/270°/임의각 모두 튀지 않고 밖으로 끌면 확대)
  if (handle) {
    handle.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();

      selectWithoutDetach();

      const elRect = el.getBoundingClientRect();
      const centerX = elRect.left + elRect.width / 2;
      const centerY = elRect.top + elRect.height / 2;

      const startMouseX = e.clientX;
      const startMouseY = e.clientY;
      const startDist = Math.hypot(startMouseX - centerX, startMouseY - centerY);
      const startWPercent = ov.w;

      const onMouseMove = (moveEvent) => {
        const curDist = Math.hypot(moveEvent.clientX - centerX, moveEvent.clientY - centerY);
        const ratio = curDist / Math.max(1, startDist);

        ov.w = Math.max(3, Math.min(60, parseFloat((startWPercent * ratio).toFixed(2))));
        const activeEl = el.isConnected ? el : document.querySelector(`.attach-overlay-item[data-id="${ov.id}"]`);
        if (activeEl) {
          activeEl.style.width = `${ov.w}%`;
        }
        syncOverlayToPreview(ov);
      };

      const onMouseUp = () => {
        window.removeEventListener("mousemove", onMouseMove);
        window.removeEventListener("mouseup", onMouseUp);
        window.removeEventListener("blur", onMouseUp);
        onSessionDataChanged();
      };

      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
      window.addEventListener("blur", onMouseUp);
    });
  }
}

// 첨부 탭 전체 컨트롤 이벤트 등록
let attachTabEventsInitialized = false;
function initAttachTabEvents() {
  if (attachTabEventsInitialized) return;
  attachTabEventsInitialized = true;

  // 1. 전체 선택 버튼
  const btnSelectAll = document.getElementById("btn-select-all-attach");
  if (btnSelectAll) {
    btnSelectAll.addEventListener("click", () => {
      const session = getCurrentSession();
      const hiddenSet = new Set(Array.isArray(appState.hiddenAttachIds) ? appState.hiddenAttachIds : []);
      const preservedHidden = (session.selectedAttaches || []).filter((id) => hiddenSet.has(id));
      session.selectedAttaches = Array.from(new Set([...preservedHidden, ...attachList.map((a) => a.id)])).sort((a, b) => a - b);
      renderAttachCardsList();
      onSessionDataChanged();
    });
  }

  // 2. 전체 해제 버튼
  const btnDeselectAll = document.getElementById("btn-deselect-all-attach");
  if (btnDeselectAll) {
    btnDeselectAll.addEventListener("click", () => {
      const session = getCurrentSession();
      const hiddenSet = new Set(Array.isArray(appState.hiddenAttachIds) ? appState.hiddenAttachIds : []);
      session.selectedAttaches = (session.selectedAttaches || []).filter((id) => hiddenSet.has(id));
      renderAttachCardsList();
      onSessionDataChanged();
    });
  }

  // 2-1. NW-32: + 서식 추가 버튼 & 드래그앤드롭 & 숨김 복원 버튼
  const btnAddAttach = document.getElementById("btn-add-attach-form");
  const inputAddAttach = document.getElementById("input-add-attach-form");
  if (btnAddAttach && inputAddAttach) {
    btnAddAttach.addEventListener("click", () => {
      inputAddAttach.value = "";
      inputAddAttach.click();
    });
    inputAddAttach.addEventListener("change", async () => {
      if (inputAddAttach.files && inputAddAttach.files.length > 0) {
        await handleAddCustomAttachFiles(inputAddAttach.files);
      }
    });
  }

  const attachListCol = document.getElementById("attach-list-column");
  if (attachListCol) {
    attachListCol.addEventListener("dragover", (e) => {
      e.preventDefault();
      e.stopPropagation();
      attachListCol.classList.add("drag-over");
    });
    attachListCol.addEventListener("dragleave", (e) => {
      if (!attachListCol.contains(e.relatedTarget)) {
        attachListCol.classList.remove("drag-over");
      }
    });
    attachListCol.addEventListener("drop", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      attachListCol.classList.remove("drag-over");
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        await handleAddCustomAttachFiles(e.dataTransfer.files);
      }
    });
  }

  const btnRestoreHidden = document.getElementById("btn-restore-hidden-attaches");
  if (btnRestoreHidden) {
    btnRestoreHidden.addEventListener("click", async () => {
      appState.hiddenAttachIds = [];
      rebuildAttachList();
      if (!attachList.some((a) => a.id === currentEditorAttachId) && attachList.length > 0) {
        currentEditorAttachId = attachList[0].id;
      }
      renderAttachCardsList();
      await renderAttachEditor();
      onSessionDataChanged();
    });
  }

  // 2-2. NW-53: 첨부 문서 페이지별 방향 회전 버튼
  const btnAttachRotCcw = document.getElementById("btn-attach-rot-ccw");
  const btnAttachRotCw = document.getElementById("btn-attach-rot-cw");
  const btnAttachRot180 = document.getElementById("btn-attach-rot-180");
  const btnAttachRotRestore = document.getElementById("btn-attach-rot-restore");
  if (btnAttachRotCcw) btnAttachRotCcw.addEventListener("click", () => rotateActiveAttachItem(-90));
  if (btnAttachRotCw) btnAttachRotCw.addEventListener("click", () => rotateActiveAttachItem(90));
  if (btnAttachRot180) btnAttachRot180.addEventListener("click", () => rotateActiveAttachItem(180));
  if (btnAttachRotRestore) btnAttachRotRestore.addEventListener("click", () => restoreActiveBuiltinAttachDirection());
  const btnGroupRotCcw = document.getElementById("btn-attach-group-rot-ccw");
  const btnGroupRotCw = document.getElementById("btn-attach-group-rot-cw");
  const btnGroupRot180 = document.getElementById("btn-attach-group-rot-180");
  if (btnGroupRotCcw) btnGroupRotCcw.addEventListener("click", () => rotateAttachGroup(-90));
  if (btnGroupRotCw) btnGroupRotCw.addEventListener("click", () => rotateAttachGroup(90));
  if (btnGroupRot180) btnGroupRot180.addEventListener("click", () => rotateAttachGroup(180));

  // 3. 결재 슬롯 빠른 도장 추가 버튼들
  document.querySelectorAll(".btn-quick-stamp").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const slot = btn.dataset.slot;
      const stampFname = appState.stamps[slot];
      if (!stampFname) {
        alert("설정 탭에서 먼저 해당 결재 도장을 등록해주세요.");
        return;
      }
      const session = getCurrentSession();
      if (!Array.isArray(session.attachOverlays)) session.attachOverlays = [];

      const newOverlay = {
        id: "ov_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        page: currentEditorAttachId,
        imageFile: stampFname,
        x: 75.0,
        y: 85.0,
        w: 12.0,
        rot: 0,
        multiply: true
      };
      session.attachOverlays.push(newOverlay);
      selectedOverlayId = newOverlay.id;
      await renderAttachEditor();
      onSessionDataChanged();
    });
  });

  // 4. 새 이미지 파일 업로드 추가
  const inputOverlayFile = document.getElementById("input-overlay-file");
  if (inputOverlayFile) {
    inputOverlayFile.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;

      try {
        const safeName = `overlay_${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        const buffer = await file.arrayBuffer();
        const bytes = Array.from(new Uint8Array(buffer));

        await tauriInvoke("save_image", { name: safeName, bytes: bytes });

        const session = getCurrentSession();
        if (!Array.isArray(session.attachOverlays)) session.attachOverlays = [];

        const newOverlay = {
          id: "ov_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          page: currentEditorAttachId,
          imageFile: safeName,
          x: 70.0,
          y: 80.0,
          w: 14.0,
          rot: 0,
          multiply: true
        };
        session.attachOverlays.push(newOverlay);
        selectedOverlayId = newOverlay.id;
        inputOverlayFile.value = "";
        await renderAttachEditor();
        onSessionDataChanged();
      } catch (err) {
        alert("오버레이 이미지 업로드 실패: " + err);
      }
    });
  }

  // 4-1. NW-33: + 글상자 추가 및 글상자 설정 줄 이벤트
  const btnAddTextOverlay = document.getElementById("btn-add-text-overlay");
  if (btnAddTextOverlay) {
    btnAddTextOverlay.addEventListener("click", async () => {
      if (!currentEditorAttachId) return;
      const session = getCurrentSession();
      if (!Array.isArray(session.attachOverlays)) session.attachOverlays = [];
      const newTextOv = {
        id: "ov_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        page: currentEditorAttachId,
        type: "text",
        text: "텍스트",
        x: 35.0,
        y: 45.0,
        w: 30.0,
        rot: 0,
        fontSize: 1.8,
        align: "left"
      };
      session.attachOverlays.push(newTextOv);
      selectedOverlayId = newTextOv.id;
      await renderAttachEditor();
      onSessionDataChanged();
    });
  }

  const inputOverlayText = document.getElementById("input-overlay-text");
  if (inputOverlayText) {
    inputOverlayText.addEventListener("input", () => {
      const session = getCurrentSession();
      if (!Array.isArray(session.attachOverlays) || !selectedOverlayId) return;
      const target = session.attachOverlays.find((o) => o.id === selectedOverlayId && o.type === "text");
      if (!target) return;
      target.text = inputOverlayText.value.slice(0, 200);
      const edEl = document.querySelector(`.attach-overlay-item[data-id="${target.id}"]`);
      if (edEl) applyTextOverlayPresentation(edEl, target, "attach-text-content");
      syncOverlayToPreview(target);
      onSessionDataChanged();
    });
  }

  const applyFontSizeChange = (nextVal) => {
    const session = getCurrentSession();
    if (!Array.isArray(session.attachOverlays) || !selectedOverlayId) return;
    const target = session.attachOverlays.find((o) => o.id === selectedOverlayId && o.type === "text");
    if (!target) return;
    const fs = clampTextFontSize(nextVal);
    target.fontSize = fs;
    const sliderFs = document.getElementById("slider-text-font-size");
    const labelFs = document.getElementById("label-text-font-size");
    if (sliderFs) sliderFs.value = fs;
    if (labelFs) labelFs.textContent = `${fs.toFixed(1)}%`;
    const edEl = document.querySelector(`.attach-overlay-item[data-id="${target.id}"]`);
    if (edEl) applyTextOverlayPresentation(edEl, target, "attach-text-content");
    syncOverlayToPreview(target);
    onSessionDataChanged();
  };

  const sliderFontSize = document.getElementById("slider-text-font-size");
  if (sliderFontSize) {
    sliderFontSize.addEventListener("input", () => applyFontSizeChange(sliderFontSize.value));
  }
  const btnFontDec = document.getElementById("btn-text-font-dec");
  if (btnFontDec) {
    btnFontDec.addEventListener("click", () => {
      const session = getCurrentSession();
      const target = (session.attachOverlays || []).find((o) => o.id === selectedOverlayId && o.type === "text");
      if (target) applyFontSizeChange((target.fontSize || 1.8) - 0.1);
    });
  }
  const btnFontInc = document.getElementById("btn-text-font-inc");
  if (btnFontInc) {
    btnFontInc.addEventListener("click", () => {
      const session = getCurrentSession();
      const target = (session.attachOverlays || []).find((o) => o.id === selectedOverlayId && o.type === "text");
      if (target) applyFontSizeChange((target.fontSize || 1.8) + 0.1);
    });
  }

  document.querySelectorAll(".btn-text-align").forEach((btn) => {
    btn.addEventListener("click", () => {
      const session = getCurrentSession();
      if (!Array.isArray(session.attachOverlays) || !selectedOverlayId) return;
      const target = session.attachOverlays.find((o) => o.id === selectedOverlayId && o.type === "text");
      if (!target) return;
      const align = normalizeTextAlign(btn.dataset.align);
      target.align = align;
      document.querySelectorAll(".btn-text-align").forEach((b) => {
        b.classList.toggle("active", b.dataset.align === align);
      });
      const edEl = document.querySelector(`.attach-overlay-item[data-id="${target.id}"]`);
      if (edEl) applyTextOverlayPresentation(edEl, target, "attach-text-content");
      syncOverlayToPreview(target);
      onSessionDataChanged();
    });
  });

  // 5. 선택된 오버레이 복제
  const btnDup = document.getElementById("btn-duplicate-overlay");
  if (btnDup) {
    btnDup.addEventListener("click", async () => {
      const session = getCurrentSession();
      if (!Array.isArray(session.attachOverlays) || !selectedOverlayId) return;
      const target = session.attachOverlays.find((o) => o.id === selectedOverlayId);
      if (!target) return;

      const clone = {
        ...target,
        id: "ov_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        x: Math.min(target.x + 3, 90),
        y: Math.min(target.y + 3, 90),
        rot: target.rot || 0
      };
      session.attachOverlays.push(clone);
      selectedOverlayId = clone.id;
      await renderAttachEditor();
      onSessionDataChanged();
    });
  }

  // 6. 선택된 오버레이 삭제
  const btnDel = document.getElementById("btn-delete-overlay");
  if (btnDel) {
    btnDel.addEventListener("click", async () => {
      const session = getCurrentSession();
      if (!Array.isArray(session.attachOverlays) || !selectedOverlayId) return;
      session.attachOverlays = session.attachOverlays.filter((o) => o.id !== selectedOverlayId);
      selectedOverlayId = null;
      await renderAttachEditor();
      onSessionDataChanged();
    });
  }

  // 7. 곱하기(배경 투명화) 체크박스
  const checkMul = document.getElementById("check-overlay-multiply");
  if (checkMul) {
    checkMul.addEventListener("change", async () => {
      const session = getCurrentSession();
      if (!Array.isArray(session.attachOverlays) || !selectedOverlayId) return;
      const target = session.attachOverlays.find((o) => o.id === selectedOverlayId);
      if (target) {
        target.multiply = checkMul.checked;
        await renderAttachEditor();
        onSessionDataChanged();
      }
    });
  }

  // 8. 서명/도장 회전 컨트롤 이벤트 (NW-5)
  // (1) 반시계 90도 회전
  const btnRotCcw = document.getElementById("btn-rot-ccw");
  if (btnRotCcw) {
    btnRotCcw.addEventListener("click", async () => {
      const session = getCurrentSession();
      if (!Array.isArray(session.attachOverlays) || !selectedOverlayId) return;
      const target = session.attachOverlays.find((o) => o.id === selectedOverlayId);
      if (!target) return;

      target.rot = ((target.rot || 0) - 90 + 360) % 360;
      syncOverlayToPreview(target);
      await renderAttachEditor();
      onSessionDataChanged();
    });
  }

  // (2) 시계 90도 회전
  const btnRotCw = document.getElementById("btn-rot-cw");
  if (btnRotCw) {
    btnRotCw.addEventListener("click", async () => {
      const session = getCurrentSession();
      if (!Array.isArray(session.attachOverlays) || !selectedOverlayId) return;
      const target = session.attachOverlays.find((o) => o.id === selectedOverlayId);
      if (!target) return;

      target.rot = ((target.rot || 0) + 90) % 360;
      syncOverlayToPreview(target);
      await renderAttachEditor();
      onSessionDataChanged();
    });
  }

  // (3) 미세 회전 슬라이더 (-45° ~ +45°)
  const sliderRot = document.getElementById("slider-overlay-rot");
  if (sliderRot) {
    const handleSlider = () => {
      const session = getCurrentSession();
      if (!Array.isArray(session.attachOverlays) || !selectedOverlayId) return;
      const target = session.attachOverlays.find((o) => o.id === selectedOverlayId);
      if (!target) return;

      const fineVal = parseInt(sliderRot.value, 10) || 0;
      const curRot = target.rot || 0;
      let nearest90 = Math.round(curRot / 90) * 90;
      let newRot = ((nearest90 + fineVal) % 360 + 360) % 360;
      target.rot = newRot;

      const labelRot = document.getElementById("label-rot-val");
      if (labelRot) labelRot.textContent = `${newRot}°`;

      const el = document.querySelector(`.attach-overlay-item[data-id="${target.id}"]`);
      if (el) el.style.transform = `rotate(${newRot}deg)`;
      syncOverlayToPreview(target);
    };

    sliderRot.addEventListener("input", handleSlider);
    sliderRot.addEventListener("change", () => {
      handleSlider();
      onSessionDataChanged();
    });
  }

  // (4) 회전 초기화 (0°)
  const btnRotReset = document.getElementById("btn-rot-reset");
  if (btnRotReset) {
    btnRotReset.addEventListener("click", async () => {
      const session = getCurrentSession();
      if (!Array.isArray(session.attachOverlays) || !selectedOverlayId) return;
      const target = session.attachOverlays.find((o) => o.id === selectedOverlayId);
      if (!target) return;

      target.rot = 0;
      syncOverlayToPreview(target);
      await renderAttachEditor();
      onSessionDataChanged();
    });
  }

  // 9. 캔버스 배경 클릭 시 선택 해제
  const canvas = document.getElementById("attach-editor-canvas");
  if (canvas) {
    canvas.addEventListener("click", (e) => {
      if (e.target.closest(".attach-overlay-item") || e.target.closest(".attach-editor-toolbar")) return;
      selectedOverlayId = null;
      renderAttachEditor();
    });
  }

  // 10. 키보드 Delete 키로 삭제
  window.addEventListener("keydown", (e) => {
    if ((e.key === "Delete" || e.key === "Backspace") && selectedOverlayId) {
      const activeTab = document.querySelector(".nav-tab.active")?.dataset.tab;
      if (activeTab !== "attach") return;
      const activeEl = document.activeElement;
      const activeTag = activeEl ? activeEl.tagName.toLowerCase() : "";
      if (activeTag === "input" || activeTag === "textarea" || activeTag === "select" || activeEl?.isContentEditable) return;

      const session = getCurrentSession();
      if (!Array.isArray(session.attachOverlays)) return;
      session.attachOverlays = session.attachOverlays.filter((o) => o.id !== selectedOverlayId);
      selectedOverlayId = null;
      renderAttachEditor();
      onSessionDataChanged();
    }
  });

  // 11. NW-34: 첨부 배치 저장·불러오기 프리셋 이벤트
  initLayoutPresetEvents();
}

// ==========================================================================
// NW-34: 첨부 배치 프리셋 저장 · 불러오기 · 기본 배치
// ==========================================================================
let layoutCopySeq = 0;

async function copyImageFile(srcFile, prefix) {
  if (!srcFile || typeof srcFile !== "string") {
    throw new Error("원본 이미지 파일명이 없습니다.");
  }
  const bytes = await tauriInvoke("read_image", { name: srcFile });
  const extMatch = srcFile.match(/\.(png|jpe?g|webp)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : "png";
  const newName = `${prefix}_${Date.now()}_${++layoutCopySeq}_${Math.random().toString(36).slice(2, 5)}.${ext}`;
  const saved = await tauriInvoke("save_image", { name: newName, bytes: Array.from(new Uint8Array(bytes)) });
  return (typeof saved === "string" && saved) ? saved : newName;
}

function defaultLayoutPresetName() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `배치 ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function saveLayoutPreset(rawName, includeSelected = true) {
  const session = getCurrentSession();
  const overlays = Array.isArray(session.attachOverlays) ? session.attachOverlays : [];
  if (overlays.length === 0) {
    alert("저장할 도장이나 글상자 배치가 없습니다.");
    return null;
  }

  if (!Array.isArray(appState.attachLayoutPresets)) appState.attachLayoutPresets = [];
  const name = (typeof rawName === "string" ? rawName.trim() : "").slice(0, 60) || defaultLayoutPresetName();
  const existingIdx = appState.attachLayoutPresets.findIndex((p) => p && p.name === name);
  if (existingIdx !== -1) {
    if (!confirm(`"${name}" 배치가 이미 존재합니다. 덮어쓰시겠습니까?`)) {
      return null;
    }
  } else if (appState.attachLayoutPresets.length >= 20) {
    alert("배치 프리셋은 최대 20개까지 저장할 수 있습니다. 기존 배치를 삭제한 뒤 다시 시도하세요.");
    return null;
  }

  const copiedFiles = [];
  const clonedOverlays = [];
  try {
    for (const ov of overlays) {
      if (!ov || typeof ov !== "object") continue;
      if (ov.type === "text") {
        clonedOverlays.push({
          page: ov.page,
          type: "text",
          text: typeof ov.text === "string" ? ov.text.slice(0, 200) : "",
          x: ov.x,
          y: ov.y,
          w: ov.w,
          rot: ov.rot || 0,
          fontSize: clampTextFontSize(ov.fontSize),
          align: normalizeTextAlign(ov.align)
        });
      } else if (ov.imageFile) {
        const copiedName = await copyImageFile(ov.imageFile, "lp");
        copiedFiles.push(copiedName);
        clonedOverlays.push({
          page: ov.page,
          imageFile: copiedName,
          x: ov.x,
          y: ov.y,
          w: ov.w,
          rot: ov.rot || 0,
          multiply: ov.multiply !== false
        });
      }
    }
  } catch (err) {
    for (const cf of copiedFiles) {
      try { await tauriInvoke("delete_image", { name: cf }); } catch (_) {}
    }
    alert(`배치 저장 실패(롤백 완료): ${err.message || err}`);
    return null;
  }

  const wasDefault = existingIdx !== -1 ? appState.attachLayoutPresets[existingIdx].isDefault === true : false;
  if (existingIdx !== -1) {
    const oldPreset = appState.attachLayoutPresets[existingIdx];
    for (const oldOv of (oldPreset.overlays || [])) {
      if (oldOv && oldOv.type !== "text" && oldOv.imageFile) {
        try { await tauriInvoke("delete_image", { name: oldOv.imageFile }); } catch (_) {}
      }
    }
  }

  const preset = {
    id: existingIdx !== -1 ? appState.attachLayoutPresets[existingIdx].id : `lp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    createdAt: new Date().toISOString(),
    overlays: clonedOverlays,
    selectedAttaches: includeSelected ? [...(session.selectedAttaches || [])] : null,
    isDefault: wasDefault
  };

  if (existingIdx !== -1) {
    appState.attachLayoutPresets[existingIdx] = preset;
  } else {
    appState.attachLayoutPresets.unshift(preset);
  }
  onSessionDataChanged();
  setStatus(`배치 프리셋 "${name}" 저장 완료`);
  return preset;
}

async function applyLayoutPresetToSession(preset, targetSession, mode = "replace", silent = false) {
  if (!preset || !targetSession) return { applied: 0, skipped: 0 };
  if (!Array.isArray(targetSession.attachOverlays)) targetSession.attachOverlays = [];
  if (!Array.isArray(targetSession.selectedAttaches)) targetSession.selectedAttaches = [];

  if (mode === "replace" && !silent && targetSession.attachOverlays.length > 0) {
    if (!confirm(`현재 회차의 기존 배치(${targetSession.attachOverlays.length}개)를 "${preset.name}" 배치로 대체하시겠습니까?`)) {
      return { applied: 0, skipped: 0, cancelled: true };
    }
  }

  const validPageIds = new Set(attachList.map((a) => a.id));
  const newOverlays = [];
  let applied = 0;
  let skipped = 0;

  for (const ov of (preset.overlays || [])) {
    if (!ov || typeof ov !== "object" || !validPageIds.has(ov.page)) {
      skipped++;
      continue;
    }
    if (!Number.isFinite(ov.x) || !Number.isFinite(ov.y) || !Number.isFinite(ov.w)) {
      skipped++;
      continue;
    }
    const newId = `ov_${Date.now()}_${++layoutCopySeq}_${Math.random().toString(36).slice(2, 5)}`;
    if (ov.type === "text") {
      newOverlays.push({
        id: newId,
        page: ov.page,
        type: "text",
        text: typeof ov.text === "string" ? ov.text.slice(0, 200) : "",
        x: ov.x,
        y: ov.y,
        w: ov.w,
        rot: Number.isFinite(ov.rot) ? ov.rot : 0,
        fontSize: clampTextFontSize(ov.fontSize),
        align: normalizeTextAlign(ov.align)
      });
      applied++;
    } else if (ov.imageFile) {
      try {
        const sessionImg = await copyImageFile(ov.imageFile, "ov");
        newOverlays.push({
          id: newId,
          page: ov.page,
          imageFile: sessionImg,
          x: ov.x,
          y: ov.y,
          w: ov.w,
          rot: Number.isFinite(ov.rot) ? ov.rot : 0,
          multiply: ov.multiply !== false
        });
        applied++;
      } catch (_) {
        skipped++;
      }
    } else {
      skipped++;
    }
  }

  if (mode === "replace") {
    targetSession.attachOverlays = newOverlays;
  } else {
    targetSession.attachOverlays.push(...newOverlays);
  }

  if (Array.isArray(preset.selectedAttaches)) {
    const validSelected = preset.selectedAttaches.filter((id) => validPageIds.has(id));
    if (mode === "replace") {
      targetSession.selectedAttaches = Array.from(new Set(validSelected)).sort((a, b) => a - b);
    } else {
      targetSession.selectedAttaches = Array.from(new Set([...targetSession.selectedAttaches, ...validSelected])).sort((a, b) => a - b);
    }
  }

  if (!silent) {
    selectedOverlayId = null;
    renderAttachCardsList();
    await renderAttachEditor();
    onSessionDataChanged();
    const summaryMsg = `${applied}개 적용, ${skipped}개 건너뜀`;
    setStatus(`배치 적용 완료 (${summaryMsg})`);
    if (skipped > 0) {
      alert(`배치 "${preset.name}" 적용 결과: ${summaryMsg}`);
    }
  }
  return { applied, skipped };
}

function renderLayoutPresetListUI() {
  const listEl = document.getElementById("layout-preset-list");
  if (!listEl) return;
  const presets = Array.isArray(appState.attachLayoutPresets) ? appState.attachLayoutPresets : [];
  if (presets.length === 0) {
    listEl.innerHTML = `<p class="empty-hint" style="text-align: center; padding: 24px;">저장된 배치 프리셋이 없습니다.</p>`;
    return;
  }

  listEl.innerHTML = "";
  presets.forEach((p) => {
    const ovs = Array.isArray(p.overlays) ? p.overlays : [];
    const textCnt = ovs.filter((o) => o && o.type === "text").length;
    const stampCnt = ovs.length - textCnt;
    const dateStr = (p.createdAt || "").slice(0, 16).replace("T", " ");

    const item = document.createElement("div");
    item.className = "preset-item";
    item.dataset.presetId = p.id;
    item.innerHTML = `
      <div class="preset-item-info">
        <div class="preset-item-name-row">
          <span class="preset-item-name">${escapeHtml(p.name)}</span>
          ${p.isDefault ? `<span class="preset-default-badge">기본 배치</span>` : ""}
        </div>
        <div class="preset-item-meta">${escapeHtml(dateStr)} · 도장 ${stampCnt}개, 글상자 ${textCnt}개${Array.isArray(p.selectedAttaches) ? ` · 서식 ${p.selectedAttaches.length}종` : ""}</div>
      </div>
      <div class="preset-item-actions">
        <button type="button" class="btn btn-sm btn-primary btn-preset-apply">적용</button>
        <button type="button" class="btn btn-sm btn-secondary btn-preset-rename">이름 변경</button>
        <button type="button" class="btn btn-sm btn-secondary btn-preset-default">${p.isDefault ? "기본 해제" : "기본으로"}</button>
        <button type="button" class="btn btn-sm btn-danger-outline btn-preset-delete">삭제</button>
      </div>
    `;

    item.querySelector(".btn-preset-apply").addEventListener("click", async () => {
      const modeInput = document.querySelector('input[name="preset-apply-mode"]:checked');
      const mode = modeInput ? modeInput.value : "replace";
      const res = await applyLayoutPresetToSession(p, getCurrentSession(), mode, false);
      if (!res.cancelled) {
        const modalLoad = document.getElementById("modal-layout-preset-load");
        if (modalLoad) modalLoad.style.display = "none";
      }
    });

    item.querySelector(".btn-preset-rename").addEventListener("click", () => {
      const next = prompt("새 배치 이름을 입력하세요 (최대 60자):", p.name);
      if (next === null) return;
      const cleaned = next.trim().slice(0, 60);
      if (!cleaned) return;
      p.name = cleaned;
      renderLayoutPresetListUI();
      onSessionDataChanged();
    });

    item.querySelector(".btn-preset-default").addEventListener("click", () => {
      const nextVal = !p.isDefault;
      presets.forEach((other) => { other.isDefault = false; });
      p.isDefault = nextVal;
      renderLayoutPresetListUI();
      onSessionDataChanged();
    });

    item.querySelector(".btn-preset-delete").addEventListener("click", async () => {
      if (!confirm(`"${p.name}" 배치 프리셋을 삭제하시겠습니까?`)) return;
      for (const ov of (p.overlays || [])) {
        if (ov && ov.type !== "text" && ov.imageFile) {
          try { await tauriInvoke("delete_image", { name: ov.imageFile }); } catch (_) {}
        }
      }
      appState.attachLayoutPresets = presets.filter((x) => x.id !== p.id);
      renderLayoutPresetListUI();
      onSessionDataChanged();
    });

    listEl.appendChild(item);
  });
}

function initLayoutPresetEvents() {
  const btnOpenSave = document.getElementById("btn-save-layout-preset");
  const modalSave = document.getElementById("modal-layout-preset-save");
  const inputName = document.getElementById("input-layout-preset-name");
  const checkSel = document.getElementById("check-save-preset-selected");
  const btnConfirmSave = document.getElementById("btn-confirm-preset-save");
  const btnCancelSave = document.getElementById("btn-cancel-preset-save");
  const btnCloseSave = document.getElementById("btn-close-preset-save");

  const closeSaveModal = () => { if (modalSave) modalSave.style.display = "none"; };

  if (btnOpenSave && modalSave) {
    btnOpenSave.addEventListener("click", () => {
      const session = getCurrentSession();
      const overlays = Array.isArray(session.attachOverlays) ? session.attachOverlays : [];
      if (overlays.length === 0) {
        alert("저장할 도장이나 글상자 배치가 없습니다.");
        return;
      }
      if (inputName) inputName.value = defaultLayoutPresetName();
      if (checkSel) checkSel.checked = true;
      modalSave.style.display = "flex";
      if (inputName) {
        inputName.focus();
        inputName.select();
      }
    });
  }
  if (btnConfirmSave) {
    btnConfirmSave.addEventListener("click", async () => {
      const saved = await saveLayoutPreset(inputName ? inputName.value : "", checkSel ? checkSel.checked : true);
      if (saved) closeSaveModal();
    });
  }
  if (btnCancelSave) btnCancelSave.addEventListener("click", closeSaveModal);
  if (btnCloseSave) btnCloseSave.addEventListener("click", closeSaveModal);
  if (modalSave) {
    modalSave.addEventListener("click", (e) => { if (e.target === modalSave) closeSaveModal(); });
  }

  const btnOpenLoad = document.getElementById("btn-load-layout-preset");
  const modalLoad = document.getElementById("modal-layout-preset-load");
  const btnCloseLoad = document.getElementById("btn-close-preset-load");
  const closeLoadModal = () => { if (modalLoad) modalLoad.style.display = "none"; };

  if (btnOpenLoad && modalLoad) {
    btnOpenLoad.addEventListener("click", () => {
      renderLayoutPresetListUI();
      modalLoad.style.display = "flex";
    });
  }
  if (btnCloseLoad) btnCloseLoad.addEventListener("click", closeLoadModal);
  if (modalLoad) {
    modalLoad.addEventListener("click", (e) => { if (e.target === modalLoad) closeLoadModal(); });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (modalSave && modalSave.style.display !== "none") closeSaveModal();
      if (modalLoad && modalLoad.style.display !== "none") closeLoadModal();
    }
  });
}

// ==========================================================================
// NW-6, NW-7, NW-8: 증빙 사진 (신분증·기초안전보건교육이수증) 및 원근 보정
// ==========================================================================

let selectedEvidenceId = null;
let isPerspectiveMode = false;
let perspectiveQuad = null; // [[x0,y0], [x1,y1], [x2,y2], [x3,y3]] in 0..1 (원본 이미지 기준)
let activeCornerIndex = 0;   // 0: 좌상(1), 1: 우상(2), 2: 우하(3), 3: 좌하(4)

function getSlotRatio(perPage) {
  if (perPage === 2) return 186.0 / 133.5; // ~1.393 (1 col x 2 rows)
  if (perPage === 6) return 90.0 / 87.0;    // ~1.034 (2 cols x 3 rows)
  return 90.0 / 133.5;                     // 4 photos: ~0.674 (2 cols x 2 rows)
}

async function resizeImageToMax2000(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 2000;
        let w = img.width;
        let h = img.height;
        if (w > maxSide || h > maxSide) {
          if (w > h) {
            h = Math.round((h * maxSide) / w);
            w = maxSide;
          } else {
            w = Math.round((w * maxSide) / h);
            h = maxSide;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else reject(new Error("캔버스 Blob 변환 실패"));
          },
          "image/jpeg",
          0.90
        );
      };
      img.onerror = () => reject(new Error("이미지 파일 디코딩 실패"));
      img.src = e.target.result;
    };
    reader.onerror = () => reject(new Error("파일 읽기 실패"));
    reader.readAsDataURL(file);
  });
}

// NW-8 & NW-9: 단일 배치 엔진 (편집기 뷰포트 & A4 미리보기 & 인쇄 모두 이 함수 사용)
// 칸 좌표계: 폭 = slotRatio, 높이 = 1.0 (무차원 단위계)
function computeEvidenceLayout(item, slotRatio, imgW, imgH) {
  const w = (imgW && imgH) ? imgW : 4;
  const h = (imgW && imgH) ? imgH : 3;
  const rot = ((item.rot || 0) % 360 + 360) % 360;
  const isRot90 = (rot === 90 || rot === 270);

  // 회전 후 원본 크기(비율): rw, rh (rot 90/270이면 imgH, imgW, 아니면 imgW, imgH)
  const rw = isRot90 ? h : w;
  const rh = isRot90 ? w : h;

  const isCover = (item.fitMode === "cover");
  // 기본 배율 scale (칸 좌표계: 폭 slotRatio, 높이 1.0)
  const scale = isCover
    ? Math.max(slotRatio / rw, 1.0 / rh)
    : Math.min(slotRatio / rw, 1.0 / rh);

  const zoom = Math.max(1.0, Math.min(5.0, item.zoom || 1.0));
  const sx = Math.max(0.5, Math.min(2.0, item.sx !== undefined ? item.sx : 1.0));
  const sy = Math.max(0.5, Math.min(2.0, item.sy !== undefined ? item.sy : 1.0));

  // 회전 후 화면 점유 크기 (칸 단위 좌표계: 사용자 눈에 보이는 가로/세로)
  const dispW = rw * scale * zoom * sx;
  const dispH = rh * scale * zoom * sy;

  // 회전 전 요소 CSS 크기 (칸 폭/높이 대비 %):
  // rot 90/270일 때: 화면 가로(dispW)는 요소의 height, 화면 세로(dispH)는 요소의 width
  // elemW% = (dispH / slotRatio) * 100, elemH% = (dispW / 1.0) * 100
  // rot 0/180일 때: 화면 가로(dispW)는 요소의 width, 화면 세로(dispH)는 요소의 height
  // elemW% = (dispW / slotRatio) * 100, elemH% = (dispH / 1.0) * 100
  const elemW_pct = isRot90 ? ((dispH / slotRatio) * 100) : ((dispW / slotRatio) * 100);
  const elemH_pct = isRot90 ? ((dispW / 1.0) * 100) : ((dispH / 1.0) * 100);

  // 이동 가능 범위 (칸 좌표계에서 칸 폭 대비 % 및 칸 높이 대비 %)
  const maxPanX = Math.abs(dispW - slotRatio) / 2;
  const maxPanY = Math.abs(dispH - 1.0) / 2;

  const maxPanX_pct = (maxPanX / slotRatio) * 100;
  const maxPanY_pct = (maxPanY / 1.0) * 100;

  const px = Math.max(-1.0, Math.min(1.0, item.px || 0));
  const py = Math.max(-1.0, Math.min(1.0, item.py || 0));

  const centerX_pct = 50 + (px * maxPanX_pct);
  const centerY_pct = 50 + (py * maxPanY_pct);

  const dispW_pct = (dispW / slotRatio) * 100;
  const dispH_pct = (dispH / 1.0) * 100;

  return {
    left: `${centerX_pct.toFixed(3)}%`,
    top: `${centerY_pct.toFixed(3)}%`,
    width: `${elemW_pct.toFixed(3)}%`,
    height: `${elemH_pct.toFixed(3)}%`,
    transform: `translate(-50%, -50%) rotate(${rot}deg)`,
    maxPanX: maxPanX_pct,
    maxPanY: maxPanY_pct,
    maxPanX_pct,
    maxPanY_pct,
    dispW,
    dispH,
    dispW_pct,
    dispH_pct,
    elemW_pct,
    elemH_pct,
    centerX_pct,
    centerY_pct
  };
}

// 하위 호환 및 테스트 스위트용 래퍼
function calculateEvidenceTransform(item, perPage, naturalW, naturalH) {
  const slotRatio = getSlotRatio(perPage);
  return computeEvidenceLayout(item, slotRatio, naturalW, naturalH);
}

function applyEvidenceTransformToImg(imgEl, item, perPage) {
  if (!imgEl) return;
  const apply = () => {
    const tf = computeEvidenceLayout(item, getSlotRatio(perPage), imgEl.naturalWidth, imgEl.naturalHeight);
    imgEl.style.position = "absolute";
    imgEl.style.left = tf.left;
    imgEl.style.top = tf.top;
    imgEl.style.width = tf.width;
    imgEl.style.height = tf.height;
    imgEl.style.transform = tf.transform;
    imgEl.style.transformOrigin = "center center";
  };
  if (imgEl.complete && imgEl.naturalWidth > 0) {
    apply();
  } else {
    imgEl.onload = apply;
  }
}

// NW-8: 볼록 사각형 및 꼬임/면적 검증 (순서 1:좌상, 2:우상, 3:우하, 4:좌하)
function validateQuad(quad) {
  if (!quad || quad.length !== 4) return { valid: false, reason: "4개의 꼭지점이 필요합니다." };

  const cross = [];
  for (let i = 0; i < 4; i++) {
    const p1 = quad[i];
    const p2 = quad[(i + 1) % 4];
    const p3 = quad[(i + 2) % 4];
    const v1x = p2[0] - p1[0];
    const v1y = p2[1] - p1[1];
    const v2x = p3[0] - p2[0];
    const v2y = p3[1] - p2[1];
    cross.push(v1x * v2y - v1y * v2x);
  }

  // 화면 좌표계(Y축 아래)에서 시계방향 볼록 사각형은 모든 외적이 양수
  const allPos = cross.every((c) => c > 1e-5);
  const allNeg = cross.every((c) => c < -1e-5);
  if (!allPos && !allNeg) {
    return { valid: false, reason: "모서리 4점이 올바른 볼록 사각형을 이루지 않습니다 (점이 교차되었거나 뒤집힘)." };
  }

  // 신발끈 공식 면적 검증 (전체 이미지의 1% 이상)
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const p1 = quad[i];
    const p2 = quad[(i + 1) % 4];
    area += (p1[0] * p2[1] - p2[0] * p1[1]);
  }
  area = Math.abs(area) * 0.5;

  if (area < 0.01) {
    return { valid: false, reason: "지정된 영역의 면적이 너무 작습니다 (최소 1% 이상 필요)." };
  }

  return { valid: true };
}

// 순수 JS 호모그래피 역변환 캔버스 생성 함수 (Heckbert 공식)
function warpEvidenceToCanvas(imageBitmapOrImg, quadNorm, useIdRatio) {
  const srcW = imageBitmapOrImg.naturalWidth || imageBitmapOrImg.width;
  const srcH = imageBitmapOrImg.naturalHeight || imageBitmapOrImg.height;

  // 원본 이미지 픽셀 좌표로 변환
  const u0 = quadNorm[0][0] * srcW, v0 = quadNorm[0][1] * srcH;
  const u1 = quadNorm[1][0] * srcW, v1 = quadNorm[1][1] * srcH;
  const u2 = quadNorm[2][0] * srcW, v2 = quadNorm[2][1] * srcH;
  const u3 = quadNorm[3][0] * srcW, v3 = quadNorm[3][1] * srcH;

  const topLen = Math.hypot(u1 - u0, v1 - v0);
  const botLen = Math.hypot(u2 - u3, v2 - v3);
  const leftLen = Math.hypot(u3 - u0, v3 - v0);
  const rightLen = Math.hypot(u2 - u1, v2 - v1);

  let dstW = Math.round(Math.max(topLen, botLen));
  let dstH = Math.round(Math.max(leftLen, rightLen));
  if (useIdRatio) {
    dstH = Math.round(dstW * (54.0 / 85.6));
  }

  // 최대 1600px 리사이즈 제한
  const maxDim = Math.max(dstW, dstH);
  if (maxDim > 1600) {
    const scale = 1600 / maxDim;
    dstW = Math.round(dstW * scale);
    dstH = Math.round(dstH * scale);
  }
  dstW = Math.max(32, dstW);
  dstH = Math.max(32, dstH);

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const srcCtx = srcCanvas.getContext("2d");
  srcCtx.drawImage(imageBitmapOrImg, 0, 0);
  const srcData = srcCtx.getImageData(0, 0, srcW, srcH);
  const srcPix = srcData.data;

  // 단위 사각형 [0,1]^2 -> 임의 4각점 호모그래피 매핑 계수 계산
  const dx1 = u1 - u2, dx2 = u3 - u2, dx3 = u0 - u1 + u2 - u3;
  const dy1 = v1 - v2, dy2 = v3 - v2, dy3 = v0 - v1 + v2 - v3;

  let a, b, c, d, e, f, g, h;
  if (dx3 === 0 && dy3 === 0) {
    a = u1 - u0; b = u3 - u0; c = u0;
    d = v1 - v0; e = v3 - v0; f = v0;
    g = 0; h = 0;
  } else {
    const det = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(det) < 1e-9) throw new Error("꼭지점이 올바른 사각형을 형성하지 않습니다.");
    g = (dx3 * dy2 - dx2 * dy3) / det;
    h = (dx1 * dy3 - dx3 * dy1) / det;
    a = u1 - u0 + g * u1;
    b = u3 - u0 + h * u3;
    c = u0;
    d = v1 - v0 + g * v1;
    e = v3 - v0 + h * v3;
    f = v0;
  }

  const dstCanvas = document.createElement("canvas");
  dstCanvas.width = dstW;
  dstCanvas.height = dstH;
  const dstCtx = dstCanvas.getContext("2d");
  const dstData = dstCtx.createImageData(dstW, dstH);
  const dstPix = dstData.data;

  const invDstW = 1.0 / dstW;
  const invDstH = 1.0 / dstH;

  let dstIdx = 0;
  for (let y = 0; y < dstH; y++) {
    const yNorm = y * invDstH;
    for (let x = 0; x < dstW; x++) {
      const xNorm = x * invDstW;
      const w = g * xNorm + h * yNorm + 1.0;
      const invW = 1.0 / w;
      const srcX = (a * xNorm + b * yNorm + c) * invW;
      const srcY = (d * xNorm + e * yNorm + f) * invW;

      const x0 = Math.floor(srcX);
      const y0 = Math.floor(srcY);
      const x1 = x0 + 1;
      const y1 = y0 + 1;

      const fx = srcX - x0;
      const fy = srcY - y0;

      const cx0 = Math.max(0, Math.min(srcW - 1, x0));
      const cx1 = Math.max(0, Math.min(srcW - 1, x1));
      const cy0 = Math.max(0, Math.min(srcH - 1, y0));
      const cy1 = Math.max(0, Math.min(srcH - 1, y1));

      const idx00 = (cy0 * srcW + cx0) * 4;
      const idx10 = (cy0 * srcW + cx1) * 4;
      const idx01 = (cy1 * srcW + cx0) * 4;
      const idx11 = (cy1 * srcW + cx1) * 4;

      for (let ch = 0; ch < 4; ch++) {
        const top = srcPix[idx00 + ch] * (1 - fx) + srcPix[idx10 + ch] * fx;
        const bot = srcPix[idx01 + ch] * (1 - fx) + srcPix[idx11 + ch] * fx;
        dstPix[dstIdx + ch] = Math.round(top * (1 - fy) + bot * fy);
      }
      dstIdx += 4;
    }
  }

  dstCtx.putImageData(dstData, 0, 0);
  return dstCanvas;
}

async function solveHomographyAndWarp(imageBitmapOrImg, quadNorm, useIdRatio) {
  const dstCanvas = warpEvidenceToCanvas(imageBitmapOrImg, quadNorm, useIdRatio);
  return new Promise((resolve) => {
    dstCanvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.90);
  });
}

function renderEvidenceTab() {
  const session = getCurrentSession();
  if (!session.evidence) {
    session.evidence = { enabled: false, perPage: 4, items: [] };
  }
  const ev = session.evidence;
  if (!Array.isArray(ev.items)) ev.items = [];

  const enableChk = document.getElementById("check-evidence-enable");
  if (enableChk) enableChk.checked = (ev.enabled === true);

  const perPageRadios = document.querySelectorAll('input[name="evidence-perPage"]');
  perPageRadios.forEach((r) => {
    r.checked = (parseInt(r.value, 10) === (ev.perPage || 4));
  });

  updateEvidenceSummaryBadge();
  renderEvidenceCardsList();
  renderEvidenceEditor();
}

function updateEvidenceSummaryBadge() {
  const badge = document.getElementById("evidence-summary-badge");
  if (!badge) return;
  const session = getCurrentSession();
  const ev = session.evidence || { items: [], perPage: 4 };
  const items = ev.items || [];
  const perPage = ev.perPage || 4;
  const pages = Math.ceil(items.length / perPage);
  badge.textContent = `${items.length}장 (${pages}쪽)`;
  badge.className = items.length > 0 ? "badge-info" : "badge-warning";
}

async function renderEvidenceCardsList() {
  const container = document.getElementById("evidence-cards-list");
  if (!container) return;
  const session = getCurrentSession();
  const ev = session.evidence || { items: [] };
  const items = ev.items || [];

  if (items.length === 0) {
    container.innerHTML = '<div class="empty-hint" style="padding:16px;text-align:center;">등록된 사진이 없습니다.<br>위 영역에 사진을 드래그하거나 [사진 추가]를 눌러주세요.</div>';
    selectedEvidenceId = null;
    renderEvidenceEditor();
    return;
  }

  if (!selectedEvidenceId || !items.some((it) => it.id === selectedEvidenceId)) {
    selectedEvidenceId = items[0].id;
  }

  container.innerHTML = "";
  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    const card = document.createElement("div");
    card.className = `evidence-card ${item.id === selectedEvidenceId ? "active" : ""}`;
    card.dataset.id = item.id;

    const imgUrl = await getImageBlobUrl(item.file);
    const rotText = (item.rot || 0) + "°";
    const zoomText = (item.zoom && item.zoom > 1.0) ? `${item.zoom.toFixed(1)}x` : "1.0x";
    const statusText = item.srcFile ? "📐보정됨" : "원본";
    const sxVal = Math.round((item.sx !== undefined ? item.sx : 1.0) * 100);
    const syVal = Math.round((item.sy !== undefined ? item.sy : 1.0) * 100);
    const stretchText = (sxVal !== 100 || syVal !== 100) ? ` | 비율 가로 ${sxVal}% 세로 ${syVal}%` : "";
    const metaText = `${rotText} | ${zoomText} | ${statusText}${stretchText}`;

    card.innerHTML = `
      <img class="evidence-card-thumb" src="${imgUrl || ''}" alt="사진 #${idx + 1}">
      <div class="evidence-card-info">
        <span class="evidence-card-title">${escapeHtml(item.name || `사진 #${idx + 1}`)}</span>
        <span class="evidence-card-meta">${escapeHtml(metaText)}</span>
      </div>
      <div class="evidence-card-actions">
        <button type="button" class="evidence-card-btn btn-ev-up" data-idx="${idx}" title="앞으로 이동" ${idx === 0 ? "disabled" : ""}>◀</button>
        <button type="button" class="evidence-card-btn btn-ev-down" data-idx="${idx}" title="뒤로 이동" ${idx === items.length - 1 ? "disabled" : ""}>▶</button>
        <button type="button" class="evidence-card-btn btn-delete-ev" data-idx="${idx}" title="사진 삭제">🗑️</button>
      </div>
    `;

    card.addEventListener("click", (e) => {
      if (e.target.closest(".evidence-card-btn")) return;
      selectedEvidenceId = item.id;
      isPerspectiveMode = false;
      perspectiveQuad = null;
      renderEvidenceCardsList();
      renderEvidenceEditor();
      updateEvidencePreviewSelection();
    });

    container.appendChild(card);
  }

  container.querySelectorAll(".btn-ev-up").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const idx = parseInt(btn.dataset.idx, 10);
      if (idx > 0) {
        const temp = items[idx];
        items[idx] = items[idx - 1];
        items[idx - 1] = temp;
        selectedEvidenceId = temp.id;
        await refreshEvidenceAll(selectedEvidenceId);
      }
    });
  });

  container.querySelectorAll(".btn-ev-down").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const idx = parseInt(btn.dataset.idx, 10);
      if (idx < items.length - 1) {
        const temp = items[idx];
        items[idx] = items[idx + 1];
        items[idx + 1] = temp;
        selectedEvidenceId = temp.id;
        await refreshEvidenceAll(selectedEvidenceId);
      }
    });
  });

  container.querySelectorAll(".btn-delete-ev").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const idx = parseInt(btn.dataset.idx, 10);
      const targetItem = items[idx];
      if (targetItem) {
        try {
          if (targetItem.file) await tauriInvoke("delete_image", { name: targetItem.file });
          if (targetItem.srcFile) await tauriInvoke("delete_image", { name: targetItem.srcFile });
        } catch (_) { }
        items.splice(idx, 1);
        selectedEvidenceId = items[Math.min(idx, items.length - 1)]?.id || null;
        isPerspectiveMode = false;
        perspectiveQuad = null;
        await refreshEvidenceAll(selectedEvidenceId);
      }
    });
  });
}

// NW-14: A4 미리보기 슬롯 선택 외곽선 동기화
function updateEvidencePreviewSelection() {
  const container = document.getElementById("sheets-evidence-container");
  if (!container) return;
  const slots = container.querySelectorAll(".evidence-slot");
  slots.forEach((slot) => {
    if (slot.classList.contains("slot-empty")) return;
    const slotId = slot.dataset.id || (slot.id && slot.id.replace(/^evidence-slot-/, ""));
    if (slotId === selectedEvidenceId) {
      slot.classList.add("selected-preview");
    } else {
      slot.classList.remove("selected-preview");
    }
  });
}

// NW-8: 편집기 -> 카드 썸네일 -> A4 미리보기를 일괄 순차 갱신하는 공통 함수
// NW-13: 미정의 renderCurrentSessionPreview()를 실제 함수인 await renderAllPreviews()로 교체
async function refreshEvidenceAll(targetId) {
  onSessionDataChanged();
  updateEvidenceSummaryBadge();
  await renderEvidenceCardsList();
  await renderEvidenceEditor();
  await renderAllPreviews();
}

async function renderEvidenceEditor() {
  const badge = document.getElementById("evidence-item-badge");
  const desc = document.getElementById("evidence-item-desc");
  const actionsBar = document.getElementById("evidence-editor-actions");
  const frame = document.getElementById("evidence-editor-frame");
  const imgEl = document.getElementById("evidence-editor-img");
  const btnRevert = document.getElementById("btn-evidence-revert-original");
  const checkCover = document.getElementById("check-evidence-cover");
  const labelRot = document.getElementById("label-evidence-rot");
  const sliderZoom = document.getElementById("slider-evidence-zoom");
  const labelZoom = document.getElementById("label-evidence-zoom");
  const sliderSx = document.getElementById("slider-evidence-sx");
  const labelSx = document.getElementById("label-evidence-sx");
  const sliderSy = document.getElementById("slider-evidence-sy");
  const labelSy = document.getElementById("label-evidence-sy");
  const perspOverlay = document.getElementById("perspective-overlay");
  const perspControls = document.getElementById("perspective-controls");
  const previewCanvas = document.getElementById("perspective-preview-canvas");

  const session = getCurrentSession();
  const ev = session.evidence || { items: [], perPage: 4 };
  const items = ev.items || [];
  const perPage = ev.perPage || 4;

  const itemIndex = items.findIndex((it) => it.id === selectedEvidenceId);
  if (itemIndex === -1) {
    if (badge) badge.textContent = "사진 선택 안 됨";
    if (desc) desc.textContent = "편집할 사진을 왼쪽 목록에서 선택하세요.";
    if (actionsBar) actionsBar.style.display = "none";
    if (frame) frame.style.display = "none";
    if (perspOverlay) perspOverlay.style.display = "none";
    if (perspControls) perspControls.style.display = "none";
    if (previewCanvas) previewCanvas.style.display = "none";
    return;
  }

  const item = items[itemIndex];
  if (badge) badge.textContent = `사진 #${itemIndex + 1} 편집 중`;
  if (desc) desc.textContent = item.srcFile ? "원근 보정 적용됨 (원본 복원 가능)" : "회전, 확대, 드래그 이동(자르기) 및 모서리 보정 가능";
  if (actionsBar) actionsBar.style.display = "flex";
  if (frame) frame.style.display = "block";

  if (btnRevert) btnRevert.style.display = item.srcFile ? "inline-block" : "none";
  if (checkCover) checkCover.checked = (item.fitMode === "cover");
  if (labelRot) labelRot.textContent = `${(item.rot || 0) % 360}°`;
  if (sliderZoom) sliderZoom.value = (item.zoom || 1.0).toFixed(2);
  if (labelZoom) labelZoom.textContent = `${(item.zoom || 1.0).toFixed(1)}x`;

  const sx = Math.max(0.5, Math.min(2.0, item.sx !== undefined ? item.sx : 1.0));
  const sy = Math.max(0.5, Math.min(2.0, item.sy !== undefined ? item.sy : 1.0));
  if (sliderSx) sliderSx.value = sx.toFixed(2);
  if (labelSx) labelSx.textContent = `${Math.round(sx * 100)}%`;
  if (sliderSy) sliderSy.value = sy.toFixed(2);
  if (labelSy) labelSy.textContent = `${Math.round(sy * 100)}%`;

  const slotRatio = getSlotRatio(perPage);
  const frameH = 340;
  const frameW = Math.round(frameH * slotRatio);
  frame.style.width = `${frameW}px`;
  frame.style.height = `${frameH}px`;

  if (previewCanvas) previewCanvas.style.display = "none";

  if (isPerspectiveMode) {
    if (perspOverlay) perspOverlay.style.display = "block";
    if (perspControls) perspControls.style.display = "block";

    // 모서리 보정 모드: 원본 이미지(srcFile ?? file)를 왜곡/회전 없이 letterbox로 표시
    const srcFileName = item.srcFile || item.file;
    const srcUrl = await getImageBlobUrl(srcFileName);
    if (imgEl && srcUrl) {
      if (imgEl.src !== srcUrl) {
        await new Promise((resolve) => {
          imgEl.onload = resolve;
          imgEl.src = srcUrl;
        });
      }

      const natW = imgEl.naturalWidth || 800;
      const natH = imgEl.naturalHeight || 600;
      const imgAspect = natW / natH;
      const frameAspect = frameW / frameH;

      let dispW, dispH, dispLeft, dispTop;
      if (imgAspect >= frameAspect) {
        dispW = frameW;
        dispH = frameW / imgAspect;
        dispLeft = 0;
        dispTop = (frameH - dispH) / 2;
      } else {
        dispH = frameH;
        dispW = frameH * imgAspect;
        dispLeft = (frameW - dispW) / 2;
        dispTop = 0;
      }

      imgEl.style.position = "absolute";
      imgEl.style.left = `${dispLeft}px`;
      imgEl.style.top = `${dispTop}px`;
      imgEl.style.width = `${dispW}px`;
      imgEl.style.height = `${dispH}px`;
      imgEl.style.transform = "none";

      const dispRect = { left: dispLeft, top: dispTop, width: dispW, height: dispH };
      window.__currentEvidenceDispRect = dispRect;
      initPerspectiveOverlay(item, dispRect, natW, natH);
    }
  } else {
    if (perspOverlay) perspOverlay.style.display = "none";
    if (perspControls) perspControls.style.display = "none";
    window.__currentEvidenceDispRect = null;

    const imgUrl = await getImageBlobUrl(item.file);
    if (imgEl && imgUrl) {
      if (imgEl.src !== imgUrl) {
        imgEl.onload = () => {
          applyEvidenceTransformToImg(imgEl, item, perPage);
        };
        imgEl.src = imgUrl;
        if (imgEl.complete && imgEl.naturalWidth > 0) {
          applyEvidenceTransformToImg(imgEl, item, perPage);
        }
      } else {
        applyEvidenceTransformToImg(imgEl, item, perPage);
      }
    }
  }
}

let isPanningEvidence = false;
let panStartX = 0, panStartY = 0;
let panStartPx = 0, panStartPy = 0;

function initEvidenceTabEvents() {
  const frame = document.getElementById("evidence-editor-frame");
  if (frame) {
    frame.addEventListener("mousedown", (e) => {
      if (isPerspectiveMode) return;
      if (e.button !== 0) return;
      const session = getCurrentSession();
      const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
      if (!item) return;

      isPanningEvidence = true;
      panStartX = e.clientX;
      panStartY = e.clientY;
      panStartPx = item.px || 0;
      panStartPy = item.py || 0;
      e.preventDefault();
    });

    window.addEventListener("mousemove", (e) => {
      if (!isPanningEvidence) return;
      const session = getCurrentSession();
      const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
      if (!item) return;

      const frameEl = document.getElementById("evidence-editor-frame");
      if (!frameEl) return;
      const frameRect = frameEl.getBoundingClientRect();
      const perPage = session.evidence?.perPage || 4;

      const imgEl = document.getElementById("evidence-editor-img");
      const tf = computeEvidenceLayout(item, getSlotRatio(perPage), imgEl.naturalWidth, imgEl.naturalHeight);

      const dx = e.clientX - panStartX;
      const dy = e.clientY - panStartY;

      if (tf.maxPanX_pct > 0) {
        const maxPanX_px = (tf.maxPanX_pct / 100) * frameRect.width;
        item.px = Math.max(-1.0, Math.min(1.0, panStartPx + (dx / maxPanX_px)));
      } else {
        item.px = 0;
      }

      if (tf.maxPanY_pct > 0) {
        const maxPanY_px = (tf.maxPanY_pct / 100) * frameRect.height;
        item.py = Math.max(-1.0, Math.min(1.0, panStartPy + (dy / maxPanY_px)));
      } else {
        item.py = 0;
      }

      applyEvidenceTransformToImg(imgEl, item, perPage);
    });

    window.addEventListener("mouseup", () => {
      if (isPanningEvidence) {
        isPanningEvidence = false;
        refreshEvidenceAll(selectedEvidenceId);
      }
    });

    frame.addEventListener("wheel", (e) => {
      if (isPerspectiveMode) return;
      e.preventDefault();
      const session = getCurrentSession();
      const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
      if (!item) return;

      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      const curZoom = item.zoom || 1.0;
      const newZoom = Math.max(1.0, Math.min(5.0, Math.round((curZoom + delta) * 20) / 20));
      item.zoom = newZoom;

      const sliderZoom = document.getElementById("slider-evidence-zoom");
      const labelZoom = document.getElementById("label-evidence-zoom");
      if (sliderZoom) sliderZoom.value = newZoom.toFixed(2);
      if (labelZoom) labelZoom.textContent = `${newZoom.toFixed(1)}x`;

      const perPage = session.evidence.perPage || 4;
      const imgEl = document.getElementById("evidence-editor-img");
      applyEvidenceTransformToImg(imgEl, item, perPage);
      refreshEvidenceAll(selectedEvidenceId);
    }, { passive: false });
  }

  // 회전 버튼
  const btnRotCcw = document.getElementById("btn-evidence-rot-ccw");
  if (btnRotCcw) {
    btnRotCcw.addEventListener("click", () => {
      const session = getCurrentSession();
      const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
      if (!item) return;
      item.rot = ((item.rot || 0) - 90 + 360) % 360;
      refreshEvidenceAll(item.id);
    });
  }

  const btnRotCw = document.getElementById("btn-evidence-rot-cw");
  if (btnRotCw) {
    btnRotCw.addEventListener("click", () => {
      const session = getCurrentSession();
      const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
      if (!item) return;
      item.rot = ((item.rot || 0) + 90) % 360;
      refreshEvidenceAll(item.id);
    });
  }

  // 키보드 단축키
  window.addEventListener("keydown", (e) => {
    const activeTab = document.querySelector(".nav-tab.active")?.dataset.tab;
    if (activeTab !== "evidence") return;
    const tag = document.activeElement?.tagName?.toLowerCase();
    if (tag === "input" || tag === "textarea") return;

    // 모서리 보정 모드: 방향키 정밀 이동 (1px, Shift 10px) & 1..4 번호키 전환
    if (isPerspectiveMode && perspectiveQuad && window.__currentEvidenceDispRect) {
      if (["1", "2", "3", "4"].includes(e.key)) {
        activeCornerIndex = parseInt(e.key, 10) - 1;
        const session = getCurrentSession();
        const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
        const imgEl = document.getElementById("evidence-editor-img");
        initPerspectiveOverlay(item, window.__currentEvidenceDispRect, imgEl?.naturalWidth || 800, imgEl?.naturalHeight || 600);
        return;
      }

      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dispRect = window.__currentEvidenceDispRect;
        const dx_norm = step / dispRect.width;
        const dy_norm = step / dispRect.height;
        const pt = perspectiveQuad[activeCornerIndex];

        if (e.key === "ArrowLeft") pt[0] = Math.max(0.0, Math.min(1.0, pt[0] - dx_norm));
        if (e.key === "ArrowRight") pt[0] = Math.max(0.0, Math.min(1.0, pt[0] + dx_norm));
        if (e.key === "ArrowUp") pt[1] = Math.max(0.0, Math.min(1.0, pt[1] - dy_norm));
        if (e.key === "ArrowDown") pt[1] = Math.max(0.0, Math.min(1.0, pt[1] + dy_norm));

        // 미리보기 닫기
        const pCan = document.getElementById("perspective-preview-canvas");
        if (pCan && pCan.style.display !== "none") {
          pCan.style.display = "none";
          const btnPreview = document.getElementById("btn-preview-perspective");
          if (btnPreview) btnPreview.textContent = "결과 미리보기";
        }

        const session = getCurrentSession();
        const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
        const imgEl = document.getElementById("evidence-editor-img");
        initPerspectiveOverlay(item, dispRect, imgEl?.naturalWidth || 800, imgEl?.naturalHeight || 600);
        return;
      }
    }

    if (e.key === "[" || e.key === "{") {
      const session = getCurrentSession();
      const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
      if (item) {
        item.rot = ((item.rot || 0) - 90 + 360) % 360;
        refreshEvidenceAll(item.id);
      }
    } else if (e.key === "]" || e.key === "}") {
      const session = getCurrentSession();
      const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
      if (item) {
        item.rot = ((item.rot || 0) + 90) % 360;
        refreshEvidenceAll(item.id);
      }
    }
  });

  // 줌 슬라이더
  const sliderZoom = document.getElementById("slider-evidence-zoom");
  if (sliderZoom) {
    sliderZoom.addEventListener("input", (e) => {
      const session = getCurrentSession();
      const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
      if (!item) return;
      const z = parseFloat(e.target.value) || 1.0;
      item.zoom = z;
      const label = document.getElementById("label-evidence-zoom");
      if (label) label.textContent = `${z.toFixed(1)}x`;
      const perPage = session.evidence.perPage || 4;
      const imgEl = document.getElementById("evidence-editor-img");
      applyEvidenceTransformToImg(imgEl, item, perPage);
    });
    sliderZoom.addEventListener("change", () => {
      refreshEvidenceAll(selectedEvidenceId);
    });
  }

  // NW-9: 가로 늘이기 슬라이더 (50% ~ 200%)
  const sliderSx = document.getElementById("slider-evidence-sx");
  if (sliderSx) {
    const applySx = (val) => {
      const session = getCurrentSession();
      const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
      if (!item) return;
      const s = Math.max(0.5, Math.min(2.0, parseFloat(val) || 1.0));
      item.sx = s;
      sliderSx.value = s.toFixed(2);
      const label = document.getElementById("label-evidence-sx");
      if (label) label.textContent = `${Math.round(s * 100)}%`;
      const perPage = session.evidence.perPage || 4;
      const imgEl = document.getElementById("evidence-editor-img");
      applyEvidenceTransformToImg(imgEl, item, perPage);
    };
    sliderSx.addEventListener("input", (e) => applySx(e.target.value));
    sliderSx.addEventListener("change", () => refreshEvidenceAll(selectedEvidenceId));
    sliderSx.addEventListener("dblclick", () => {
      applySx(1.0);
      refreshEvidenceAll(selectedEvidenceId);
    });
  }

  // NW-9: 세로 늘이기 슬라이더 (50% ~ 200%)
  const sliderSy = document.getElementById("slider-evidence-sy");
  if (sliderSy) {
    const applySy = (val) => {
      const session = getCurrentSession();
      const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
      if (!item) return;
      const s = Math.max(0.5, Math.min(2.0, parseFloat(val) || 1.0));
      item.sy = s;
      sliderSy.value = s.toFixed(2);
      const label = document.getElementById("label-evidence-sy");
      if (label) label.textContent = `${Math.round(s * 100)}%`;
      const perPage = session.evidence.perPage || 4;
      const imgEl = document.getElementById("evidence-editor-img");
      applyEvidenceTransformToImg(imgEl, item, perPage);
    };
    sliderSy.addEventListener("input", (e) => applySy(e.target.value));
    sliderSy.addEventListener("change", () => refreshEvidenceAll(selectedEvidenceId));
    sliderSy.addEventListener("dblclick", () => {
      applySy(1.0);
      refreshEvidenceAll(selectedEvidenceId);
    });
  }

  // NW-9: 가로/세로 비율 초기화 (100%)
  const btnResetStretch = document.getElementById("btn-evidence-reset-stretch");
  if (btnResetStretch) {
    btnResetStretch.addEventListener("click", () => {
      const session = getCurrentSession();
      const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
      if (!item) return;
      item.sx = 1.0;
      item.sy = 1.0;
      refreshEvidenceAll(item.id);
    });
  }

  // 맞춤 및 위치 초기화
  const btnResetFit = document.getElementById("btn-evidence-reset-fit");
  if (btnResetFit) {
    btnResetFit.addEventListener("click", () => {
      const session = getCurrentSession();
      const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
      if (!item) return;
      item.zoom = 1.0;
      item.sx = 1.0;
      item.sy = 1.0;
      item.px = 0;
      item.py = 0;
      item.fitMode = "contain";
      refreshEvidenceAll(item.id);
    });
  }

  // NW-20: 전체 사진 일괄 맞춤/비율/회전 핸들러
  const btnAllFit = document.getElementById("btn-evidence-all-fit");
  if (btnAllFit) {
    btnAllFit.addEventListener("click", () => {
      const session = getCurrentSession();
      const items = session.evidence?.items || [];
      if (items.length === 0) return;
      if (!confirm(`등록된 사진 ${items.length}장 모두 맞춤 및 위치를 초기화합니다. 계속하시겠습니까?`)) {
        return;
      }
      items.forEach((item) => {
        item.zoom = 1.0;
        item.sx = 1.0;
        item.sy = 1.0;
        item.px = 0;
        item.py = 0;
        item.fitMode = "contain";
      });
      refreshEvidenceAll(selectedEvidenceId);
    });
  }

  const btnAllStretch = document.getElementById("btn-evidence-all-stretch");
  if (btnAllStretch) {
    btnAllStretch.addEventListener("click", () => {
      const session = getCurrentSession();
      const items = session.evidence?.items || [];
      if (items.length === 0) return;
      if (!confirm(`등록된 사진 ${items.length}장 모두 가로/세로 비율을 100%로 초기화합니다. 계속하시겠습니까?`)) {
        return;
      }
      items.forEach((item) => {
        item.sx = 1.0;
        item.sy = 1.0;
      });
      refreshEvidenceAll(selectedEvidenceId);
    });
  }

  const btnAllRotCw = document.getElementById("btn-evidence-all-rot-cw");
  if (btnAllRotCw) {
    btnAllRotCw.addEventListener("click", () => {
      const session = getCurrentSession();
      const items = session.evidence?.items || [];
      if (items.length === 0) return;
      if (!confirm(`등록된 사진 ${items.length}장 모두 시계 방향으로 90° 회전합니다. 계속하시겠습니까?`)) {
        return;
      }
      items.forEach((item) => {
        item.rot = ((item.rot || 0) + 90) % 360;
      });
      refreshEvidenceAll(selectedEvidenceId);
    });
  }

  // 꽉 채우기 토글
  const checkCover = document.getElementById("check-evidence-cover");
  if (checkCover) {
    checkCover.addEventListener("change", (e) => {
      const session = getCurrentSession();
      const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
      if (!item) return;
      item.fitMode = e.target.checked ? "cover" : "contain";
      refreshEvidenceAll(item.id);
    });
  }

  // 출력 포함 토글
  const checkEnable = document.getElementById("check-evidence-enable");
  if (checkEnable) {
    checkEnable.addEventListener("change", (e) => {
      const session = getCurrentSession();
      if (!session.evidence) session.evidence = { enabled: false, perPage: 4, items: [] };
      session.evidence.enabled = e.target.checked;
      refreshEvidenceAll(selectedEvidenceId);
    });
  }

  // 페이지당 장수 라디오
  document.querySelectorAll('input[name="evidence-perPage"]').forEach((r) => {
    r.addEventListener("change", (e) => {
      const session = getCurrentSession();
      if (!session.evidence) session.evidence = { enabled: false, perPage: 4, items: [] };
      session.evidence.perPage = parseInt(e.target.value, 10) || 4;
      refreshEvidenceAll(selectedEvidenceId);
    });
  });

  // 파일 업로드 및 드롭존
  const inputFiles = document.getElementById("input-evidence-files");
  if (inputFiles) {
    inputFiles.addEventListener("change", async (e) => {
      if (e.target.files && e.target.files.length > 0) {
        await handleAddEvidenceFiles(Array.from(e.target.files));
      }
      inputFiles.value = "";
    });
  }

  const dropzone = document.getElementById("evidence-dropzone");
  if (dropzone) {
    dropzone.addEventListener("click", () => {
      if (inputFiles) inputFiles.click();
    });
    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.classList.add("dragover");
    });
    dropzone.addEventListener("dragleave", () => {
      dropzone.classList.remove("dragover");
    });
    dropzone.addEventListener("drop", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove("dragover");
      if (e.dataTransfer && e.dataTransfer.files) {
        await handleAddEvidenceFiles(Array.from(e.dataTransfer.files));
      }
    });
  }

  // Ctrl+V 붙여넣기 지원
  window.addEventListener("paste", async (e) => {
    const activeTab = document.querySelector(".nav-tab.active")?.dataset.tab;
    if (activeTab !== "evidence") return;
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith("image/")) {
        const f = items[i].getAsFile();
        if (f) imageFiles.push(f);
      }
    }
    if (imageFiles.length > 0) {
      await handleAddEvidenceFiles(imageFiles);
    }
  });

  // 원근 보정 모드 토글
  const btnPerspective = document.getElementById("btn-evidence-perspective");
  if (btnPerspective) {
    btnPerspective.addEventListener("click", () => {
      isPerspectiveMode = !isPerspectiveMode;
      perspectiveQuad = null;
      activeCornerIndex = 0;
      renderEvidenceEditor();
    });
  }

  const btnCancelPersp = document.getElementById("btn-cancel-perspective");
  if (btnCancelPersp) {
    btnCancelPersp.addEventListener("click", () => {
      isPerspectiveMode = false;
      perspectiveQuad = null;
      renderEvidenceEditor();
    });
  }

  // 결과 미리보기 버튼
  const btnPreviewPersp = document.getElementById("btn-preview-perspective");
  if (btnPreviewPersp) {
    btnPreviewPersp.addEventListener("click", async () => {
      const previewCanvas = document.getElementById("perspective-preview-canvas");
      if (!previewCanvas) return;
      if (previewCanvas.style.display !== "none") {
        previewCanvas.style.display = "none";
        btnPreviewPersp.textContent = "결과 미리보기";
        return;
      }

      const val = validateQuad(perspectiveQuad);
      if (!val.valid) {
        alert("미리보기를 생성할 수 없습니다: " + val.reason);
        return;
      }

      try {
        setStatus("미리보기 연산 중...");
        const session = getCurrentSession();
        const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
        if (!item) return;
        const srcFileName = item.srcFile || item.file;
        const srcUrl = await getImageBlobUrl(srcFileName);
        const tempImg = new Image();
        await new Promise((res, rej) => {
          tempImg.onload = res;
          tempImg.onerror = rej;
          tempImg.src = srcUrl;
        });

        const useIdRatio = document.getElementById("check-perspective-id-ratio")?.checked === true;
        const warpedCanvas = warpEvidenceToCanvas(tempImg, perspectiveQuad, useIdRatio);

        previewCanvas.width = warpedCanvas.width;
        previewCanvas.height = warpedCanvas.height;
        const pCtx = previewCanvas.getContext("2d");
        pCtx.drawImage(warpedCanvas, 0, 0);
        previewCanvas.style.display = "block";
        btnPreviewPersp.textContent = "미리보기 닫기";
        setStatus("보정 결과 미리보기가 표시되었습니다.");
      } catch (err) {
        alert("미리보기 생성 실패: " + err.message);
        setStatus("미리보기 실패", true);
      }
    });
  }

  // 원본 복원
  const btnRevert = document.getElementById("btn-evidence-revert-original");
  if (btnRevert) {
    btnRevert.addEventListener("click", async () => {
      const session = getCurrentSession();
      const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
      if (!item || !item.srcFile) return;
      if (!confirm("보정 전 원본 이미지로 되돌리시겠습니까?")) return;

      try {
        await tauriInvoke("delete_image", { name: item.file });
      } catch (_) { }

      item.file = item.srcFile;
      delete item.srcFile;
      delete item.quad;
      item.rot = 0;
      item.zoom = 1.0;
      item.sx = 1.0;
      item.sy = 1.0;
      item.px = 0;
      item.py = 0;
      isPerspectiveMode = false;
      perspectiveQuad = null;

      await refreshEvidenceAll(item.id);
      setStatus("원본 사진으로 복원되었습니다.");
    });
  }

  // 원근 보정 적용
  const btnApplyPersp = document.getElementById("btn-apply-perspective");
  if (btnApplyPersp) {
    btnApplyPersp.addEventListener("click", async () => {
      const session = getCurrentSession();
      const item = (session.evidence?.items || []).find((it) => it.id === selectedEvidenceId);
      if (!item || !perspectiveQuad) return;

      const val = validateQuad(perspectiveQuad);
      if (!val.valid) {
        alert("원근 보정을 적용할 수 없습니다: " + val.reason);
        return;
      }

      try {
        setStatus("원근 보정 연산 및 저장 중...");
        const useIdRatio = document.getElementById("check-perspective-id-ratio")?.checked === true;

        // 항상 원본 파일(srcFile ?? file)을 입력으로 사용 (이중 왜곡 원천 차단)
        const srcFileName = item.srcFile || item.file;
        const srcUrl = await getImageBlobUrl(srcFileName);
        const tempImg = new Image();
        await new Promise((res, rej) => {
          tempImg.onload = res;
          tempImg.onerror = rej;
          tempImg.src = srcUrl;
        });

        const warpedBlob = await solveHomographyAndWarp(tempImg, perspectiveQuad, useIdRatio);
        const arrayBuf = await warpedBlob.arrayBuffer();
        const bytes = Array.from(new Uint8Array(arrayBuf));

        const newName = `evidence_${session.id}_warped_${Date.now()}.jpg`;
        const savedName = await tauriInvoke("save_image", { name: newName, bytes: bytes });

        if (!item.srcFile) {
          item.srcFile = item.file; // 최초 보정 시 원본 보존
        } else {
          try { await tauriInvoke("delete_image", { name: item.file }); } catch (_) { }
        }
        item.file = savedName;
        item.quad = JSON.parse(JSON.stringify(perspectiveQuad));
        item.rot = 0;
        item.zoom = 1.0;
        item.sx = 1.0;
        item.sy = 1.0;
        item.px = 0;
        item.py = 0;

        isPerspectiveMode = false;
        perspectiveQuad = null;

        await refreshEvidenceAll(item.id);
        setStatus("모서리 원근 보정이 적용되었습니다.");
      } catch (err) {
        alert("원근 보정 실패: " + err.message);
        setStatus("원근 보정 실패", true);
      }
    });
  }

  // NW-14: 우측 A4 실시간 미리보기에서 증빙 사진 슬롯 클릭 시 선택 및 편집기 연동
  initEvidencePreviewClickEvents();
}

// NW-14: A4 미리보기 증빙 슬롯 클릭 이벤트 위임 리스너
function initEvidencePreviewClickEvents() {
  const printContainer = document.getElementById("print-container");
  if (!printContainer) return;

  printContainer.addEventListener("click", async (e) => {
    const slot = e.target.closest(".evidence-slot");
    if (!slot || slot.classList.contains("slot-empty")) return;

    const targetId = slot.dataset.id || (slot.id && slot.id.replace(/^evidence-slot-/, ""));
    if (!targetId) return;

    const session = getCurrentSession();
    const ev = session?.evidence;
    if (!ev || !Array.isArray(ev.items) || !ev.items.some((it) => it.id === targetId)) return;

    const activeTabEl = document.querySelector(".nav-tab.active");
    const isEvidenceTab = activeTabEl?.dataset.tab === "evidence";

    // 편집기 선택 변경이 없는 클릭(이미 선택된 사진)이고 증빙 탭이면 불필요한 재렌더 없이 무시
    if (selectedEvidenceId === targetId && isEvidenceTab) {
      return;
    }

    // 모서리 원근 보정 모드 중이었다면 안전하게 취소/전환 (카드 클릭과 동일)
    isPerspectiveMode = false;
    perspectiveQuad = null;

    selectedEvidenceId = targetId;

    // 현재 탭이 증빙이 아니면 증빙 탭으로 전환
    if (!isEvidenceTab) {
      const evTab = document.querySelector('.nav-tab[data-tab="evidence"]');
      if (evTab) evTab.click();
    }

    await refreshEvidenceAll(targetId);

    // 왼쪽 카드 목록에서 해당 카드가 보이도록 scrollIntoView
    const card = document.querySelector(`.evidence-card[data-id="${targetId}"]`);
    if (card) {
      card.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  });
}

async function handleAddEvidenceFiles(files) {
  const imageFiles = files.filter((f) => f.type.startsWith("image/"));
  if (imageFiles.length === 0) {
    alert("이미지 파일만 추가할 수 있습니다.");
    return;
  }
  const session = getCurrentSession();
  if (!session.evidence) session.evidence = { enabled: false, perPage: 4, items: [] };
  if (!Array.isArray(session.evidence.items)) session.evidence.items = [];

  setStatus(`증빙 사진 ${imageFiles.length}장 처리 중...`);
  let lastAddedId = null;
  for (let i = 0; i < imageFiles.length; i++) {
    const file = imageFiles[i];
    try {
      const resizedBlob = await resizeImageToMax2000(file);
      const arrayBuf = await resizedBlob.arrayBuffer();
      const bytes = Array.from(new Uint8Array(arrayBuf));
      const safeName = `evidence_${session.id}_${Date.now()}_${i}.jpg`;
      const savedName = await tauriInvoke("save_image", { name: safeName, bytes: bytes });

      const newItem = {
        id: `ev_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        file: savedName,
        rot: 0,
        zoom: 1.0,
        sx: 1.0,
        sy: 1.0,
        px: 0,
        py: 0,
        fitMode: "contain"
      };
      session.evidence.items.push(newItem);
      lastAddedId = newItem.id;
    } catch (err) {
      console.error("증빙 사진 저장 오류:", err);
    }
  }

  if (lastAddedId) {
    selectedEvidenceId = lastAddedId;
  }
  session.evidence.enabled = true;
  await refreshEvidenceAll(selectedEvidenceId);
  setStatus(`증빙 사진 ${imageFiles.length}장 등록 완료`);
}

function initPerspectiveOverlay(item, dispRect, natW, natH) {
  const overlay = document.getElementById("perspective-overlay");
  const svg = document.getElementById("perspective-svg");
  const magnifier = document.getElementById("perspective-magnifier");
  const validationMsg = document.getElementById("perspective-validation-msg");
  const btnApply = document.getElementById("btn-apply-perspective");
  const btnPreview = document.getElementById("btn-preview-perspective");
  const imgEl = document.getElementById("evidence-editor-img");
  if (!overlay || !svg) return;

  // Quad 초기화: 원본 이미지 비율 기준 0..1 (기본 5% 인셋)
  if (!perspectiveQuad) {
    if (item.quad && Array.isArray(item.quad) && item.quad.length === 4) {
      perspectiveQuad = JSON.parse(JSON.stringify(item.quad));
    } else {
      perspectiveQuad = [
        [0.05, 0.05], // 0: TL (1번 좌상)
        [0.95, 0.05], // 1: TR (2번 우상)
        [0.95, 0.95], // 2: BR (3번 우하)
        [0.05, 0.95]  // 3: BL (4번 좌하)
      ];
    }
  }

  function updateMagnifierAt(cornerIdx) {
    if (!magnifier || !imgEl) return;
    const pt = perspectiveQuad[cornerIdx];
    const fx = dispRect.left + pt[0] * dispRect.width;
    const fy = dispRect.top + pt[1] * dispRect.height;

    magnifier.style.display = "block";
    magnifier.style.left = `${fx}px`;
    magnifier.style.top = `${fy}px`;
    if (fy < 140) {
      magnifier.style.transform = "translate(-50%, 25px)";
    } else {
      magnifier.style.transform = "translate(-50%, -145px)";
    }

    const mCtx = magnifier.getContext("2d");
    mCtx.clearRect(0, 0, 120, 120);

    const u = pt[0] * natW;
    const v = pt[1] * natH;
    // 3배 확대 (120 / 3 = 40px 영역)
    mCtx.drawImage(imgEl, u - 20, v - 20, 40, 40, 0, 0, 120, 120);

    // 십자선
    mCtx.beginPath();
    mCtx.moveTo(60, 40); mCtx.lineTo(60, 80);
    mCtx.moveTo(40, 60); mCtx.lineTo(80, 60);
    mCtx.strokeStyle = "#f97316";
    mCtx.lineWidth = 1.5;
    mCtx.stroke();

    // 테두리 원
    mCtx.beginPath();
    mCtx.arc(60, 60, 58, 0, Math.PI * 2);
    mCtx.strokeStyle = "#38bdf8";
    mCtx.lineWidth = 2;
    mCtx.stroke();
  }

  function hideMagnifier() {
    if (magnifier) magnifier.style.display = "none";
  }

  function updateHandlesAndPolygon() {
    // dispRect 기준 화면 픽셀 좌표
    const pts = perspectiveQuad.map((p) => [
      dispRect.left + p[0] * dispRect.width,
      dispRect.top + p[1] * dispRect.height
    ]);
    const pointsAttr = pts.map((p) => `${p[0]},${p[1]}`).join(" ");

    const val = validateQuad(perspectiveQuad);
    const strokeColor = val.valid ? "#0284c7" : "#ef4444";
    const fillColor = val.valid ? "rgba(2, 132, 199, 0.15)" : "rgba(239, 68, 68, 0.20)";

    svg.innerHTML = `
      <polygon points="${pointsAttr}" fill="${fillColor}" stroke="${strokeColor}" stroke-width="2" stroke-dasharray="4 2" />
      <line x1="${pts[0][0]}" y1="${pts[0][1]}" x2="${pts[1][0]}" y2="${pts[1][1]}" stroke="${val.valid ? '#38bdf8' : '#f87171'}" stroke-width="2" />
      <line x1="${pts[1][0]}" y1="${pts[1][1]}" x2="${pts[2][0]}" y2="${pts[2][1]}" stroke="${val.valid ? '#38bdf8' : '#f87171'}" stroke-width="2" />
      <line x1="${pts[2][0]}" y1="${pts[2][1]}" x2="${pts[3][0]}" y2="${pts[3][1]}" stroke="${val.valid ? '#38bdf8' : '#f87171'}" stroke-width="2" />
      <line x1="${pts[3][0]}" y1="${pts[3][1]}" x2="${pts[0][0]}" y2="${pts[0][1]}" stroke="${val.valid ? '#38bdf8' : '#f87171'}" stroke-width="2" />
    `;

    for (let c = 0; c < 4; c++) {
      const handle = document.getElementById(`corner-${c}`);
      if (handle) {
        handle.style.left = `${pts[c][0]}px`;
        handle.style.top = `${pts[c][1]}px`;
        if (c === activeCornerIndex) {
          handle.classList.add("active-handle");
        } else {
          handle.classList.remove("active-handle");
        }
      }
    }

    if (btnApply) btnApply.disabled = !val.valid;
    if (btnPreview) btnPreview.disabled = !val.valid;
    if (validationMsg) {
      if (val.valid) {
        validationMsg.style.display = "none";
      } else {
        validationMsg.style.display = "block";
        validationMsg.textContent = val.reason;
      }
    }
  }

  updateHandlesAndPolygon();

  overlay.querySelectorAll(".perspective-handle").forEach((h) => {
    h.onmousedown = (e) => {
      e.stopPropagation();
      e.preventDefault();
      const corner = parseInt(h.dataset.corner, 10);
      activeCornerIndex = corner;
      updateHandlesAndPolygon();
      updateMagnifierAt(corner);

      // 미리보기 닫기
      const pCan = document.getElementById("perspective-preview-canvas");
      if (pCan && pCan.style.display !== "none") {
        pCan.style.display = "none";
        if (btnPreview) btnPreview.textContent = "결과 미리보기";
      }

      const frameEl = document.getElementById("evidence-editor-frame");
      const frameRect = frameEl.getBoundingClientRect();
      const zoom = getContentZoom();

      const onMouseMove = (moveEvent) => {
        const fx = (moveEvent.clientX - frameRect.left) / zoom;
        const fy = (moveEvent.clientY - frameRect.top) / zoom;

        const clampedFx = Math.max(dispRect.left, Math.min(dispRect.left + dispRect.width, fx));
        const clampedFy = Math.max(dispRect.top, Math.min(dispRect.top + dispRect.height, fy));

        const nx = Math.max(0.0, Math.min(1.0, (clampedFx - dispRect.left) / dispRect.width));
        const ny = Math.max(0.0, Math.min(1.0, (clampedFy - dispRect.top) / dispRect.height));

        perspectiveQuad[corner] = [nx, ny];
        updateHandlesAndPolygon();
        updateMagnifierAt(corner);
      };

      const onMouseUp = () => {
        hideMagnifier();
        window.removeEventListener("mousemove", onMouseMove);
        window.removeEventListener("mouseup", onMouseUp);
      };

      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
    };
  });
}

// ==========================================================================
// NW-10: 교안 자료 관리 (Lesson Materials) 로직
// ==========================================================================

let selectedLessonId = null;
let pdfJsLoadPromise = null;
let pendingImportFile = null;
let pendingImportIsReplace = false;

// pdf.js 동적 지연 로딩 (초기 구동 지연 0ms 유지)
function ensurePdfJsLoaded() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (pdfJsLoadPromise) return pdfJsLoadPromise;

  pdfJsLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "vendor/pdfjs/pdf.min.js";
    script.onload = () => {
      if (window.pdfjsLib) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdfjs/pdf.worker.min.js";
        resolve(window.pdfjsLib);
      } else {
        reject(new Error("pdfjsLib 객체를 찾을 수 없습니다."));
      }
    };
    script.onerror = () => {
      pdfJsLoadPromise = null;
      reject(new Error("pdf.js 스크립트 로드 실패"));
    };
    document.head.appendChild(script);
  });
  return pdfJsLoadPromise;
}

// PDF 파일을 읽어 페이지별 A4 세로 이미지로 변환하여 save_image로 저장
async function convertPdfToLessonPages(fileOrBuffer, lessonId, options = {}, onProgress = null) {
  const pdfjs = await ensurePdfJsLoaded();

  let arrayBuffer;
  if (fileOrBuffer instanceof ArrayBuffer) {
    arrayBuffer = fileOrBuffer;
  } else if (fileOrBuffer instanceof Blob || fileOrBuffer instanceof File) {
    arrayBuffer = await fileOrBuffer.arrayBuffer();
  } else if (fileOrBuffer && fileOrBuffer.buffer) {
    arrayBuffer = fileOrBuffer.buffer;
  } else {
    throw new Error("유효하지 않은 파일 데이터 형식입니다.");
  }

  let doc;
  try {
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(arrayBuffer),
      cMapPacked: true
    });
    doc = await loadingTask.promise;
  } catch (err) {
    if (err && err.name === "PasswordException") {
      throw new Error("암호로 보호된 PDF는 지원되지 않습니다. 암호를 해제한 후 시도하세요.");
    }
    throw new Error(`PDF 문서를 열 수 없습니다 (손상되었거나 올바르지 않은 형식): ${err.message || err}`);
  }

  const numPages = doc.numPages;
  if (numPages <= 0) {
    throw new Error("PDF에 페이지가 없습니다.");
  }

  const excludeFirst = (options.excludeFirst === true);
  const rotateLandscape = (options.rotateLandscape === true);

  const savedPages = [];
  const newlySavedFiles = [];

  // A4 세로 규격 150dpi: 폭 1240px, 높이 1754px
  const targetW = 1240;
  const targetH = 1754;

  try {
    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      if (onProgress) {
        onProgress(pageNum, numPages);
      }
      await new Promise((r) => setTimeout(r, 10));

      const page = await doc.getPage(pageNum);
      let rotation = 0;
      const initialVp = page.getViewport({ scale: 1.0 });
      if (rotateLandscape && initialVp.width > initialVp.height) {
        rotation = 90;
      }
      const vp = page.getViewport({ scale: 1.0, rotation });

      const scale = Math.min(targetW / vp.width, targetH / vp.height);
      const scaledVp = page.getViewport({ scale, rotation });

      const renderCanvas = document.createElement("canvas");
      renderCanvas.width = Math.round(scaledVp.width);
      renderCanvas.height = Math.round(scaledVp.height);
      const renderCtx = renderCanvas.getContext("2d", { alpha: false });
      renderCtx.fillStyle = "#ffffff";
      renderCtx.fillRect(0, 0, renderCanvas.width, renderCanvas.height);

      await page.render({
        canvasContext: renderCtx,
        viewport: scaledVp
      }).promise;

      const a4Canvas = document.createElement("canvas");
      a4Canvas.width = targetW;
      a4Canvas.height = targetH;
      const a4Ctx = a4Canvas.getContext("2d", { alpha: false });
      a4Ctx.fillStyle = "#ffffff";
      a4Ctx.fillRect(0, 0, targetW, targetH);

      const dx = Math.round((targetW - renderCanvas.width) / 2);
      const dy = Math.round((targetH - renderCanvas.height) / 2);
      a4Ctx.drawImage(renderCanvas, dx, dy);

      const blob = await new Promise((res, rej) => {
        a4Canvas.toBlob((b) => {
          if (b) res(b);
          else rej(new Error("캔버스 이미지 변환 실패"));
        }, "image/jpeg", 0.85);
      });

      renderCanvas.width = 1;
      renderCanvas.height = 1;
      a4Canvas.width = 1;
      a4Canvas.height = 1;

      const safeName = `lesson_${lessonId}_p${pageNum}.jpg`;
      const arrayBuf = await blob.arrayBuffer();
      const bytes = Array.from(new Uint8Array(arrayBuf));

      const savedName = await tauriInvoke("save_image", { name: safeName, bytes });
      newlySavedFiles.push(savedName);

      const include = (pageNum === 1 && excludeFirst) ? false : true;
      savedPages.push({
        file: savedName,
        include: include
      });
    }
  } catch (err) {
    for (const f of newlySavedFiles) {
      try {
        await tauriInvoke("delete_image", { name: f });
      } catch (_) { }
    }
    throw err;
  }

  return savedPages;
}

async function renderLessonsTab() {
  const lessons = appState.lessons || [];
  if (lessons.length === 0) {
    selectedLessonId = null;
  } else if (!selectedLessonId || !lessons.some((l) => l.id === selectedLessonId)) {
    selectedLessonId = lessons[0].id;
  }

  renderLessonCardsList();
  await renderLessonDetail();
}

function renderLessonCardsList() {
  const container = document.getElementById("lessons-cards-list");
  const countBadge = document.getElementById("lessons-total-count");
  if (!container) return;

  const lessons = appState.lessons || [];
  if (countBadge) countBadge.textContent = `${lessons.length}개`;

  if (lessons.length === 0) {
    container.innerHTML = `<div class="empty-hint" style="padding: 20px; text-align: center;">등록된 교안이 없습니다.<br>위 영역에 PDF를 드래그하거나 [교안 PDF 추가]를 눌러주세요.</div>`;
    return;
  }

  container.innerHTML = "";
  lessons.forEach((l) => {
    const card = document.createElement("div");
    card.className = `lesson-card ${l.id === selectedLessonId ? "active" : ""}`;
    card.dataset.id = l.id;

    const totalPages = (l.pages || []).length;
    const incPages = (l.pages || []).filter((p) => p.include).length;

    let tagsHtml = "";
    if (Array.isArray(l.works) && l.works.length > 0) {
      l.works.forEach((wno) => {
        const foundWork = (specialEduData.works || []).find((w) => w.no === wno);
        const label = foundWork ? foundWork.label : `${wno}번 작업`;
        tagsHtml += `<span class="lesson-tag" title="${escapeHtml(label)}">${escapeHtml(label)}</span>`;
      });
    } else {
      tagsHtml = `<span class="lesson-tag" style="color: #94a3b8; background: #f1f5f9;">연결 공종 없음</span>`;
    }

    card.innerHTML = `
      <div class="lesson-card-title">${escapeHtml(l.title || "무제 교안")}</div>
      <div class="lesson-card-meta">
        <span>📄 총 ${totalPages}쪽 (출력 ${incPages}쪽)</span>
      </div>
      <div class="lesson-card-tags">
        ${tagsHtml}
      </div>
    `;

    card.addEventListener("click", () => {
      selectedLessonId = l.id;
      renderLessonCardsList();
      renderLessonDetail();
    });

    container.appendChild(card);
  });
}

async function renderLessonDetail() {
  const emptyBox = document.getElementById("lesson-detail-empty");
  const detailBox = document.getElementById("lesson-detail-box");
  if (!emptyBox || !detailBox) return;

  const lessons = appState.lessons || [];
  const lesson = lessons.find((l) => l.id === selectedLessonId);

  if (!lesson) {
    emptyBox.style.display = "block";
    detailBox.style.display = "none";
    return;
  }

  emptyBox.style.display = "none";
  detailBox.style.display = "block";

  const titleInput = document.getElementById("input-lesson-title");
  if (titleInput) {
    titleInput.value = lesson.title || "";
  }

  renderLessonWorksSelector(lesson);
  await renderLessonPagesGrid(lesson);
}

function renderLessonWorksSelector(lesson) {
  const container = document.getElementById("lesson-works-selector");
  if (!container || !specialEduData || !Array.isArray(specialEduData.works)) return;

  const searchInput = document.getElementById("input-lesson-works-search");
  const keyword = (searchInput?.value || "").trim().toLowerCase();

  const works = specialEduData.works;
  container.innerHTML = "";

  works.forEach((w) => {
    const isChecked = Array.isArray(lesson.works) && lesson.works.includes(w.no);
    const matches = !keyword || w.label.toLowerCase().includes(keyword) || String(w.no).includes(keyword);

    const label = document.createElement("label");
    label.className = "lesson-work-chk-item";
    label.style.display = matches ? "flex" : "none";
    label.innerHTML = `
      <input type="checkbox" data-work-no="${w.no}" ${isChecked ? "checked" : ""}>
      <span>${w.label}</span>
    `;

    const chk = label.querySelector("input");
    chk.addEventListener("change", () => {
      if (!Array.isArray(lesson.works)) lesson.works = [];
      if (chk.checked) {
        if (!lesson.works.includes(w.no)) lesson.works.push(w.no);
      } else {
        lesson.works = lesson.works.filter((no) => no !== w.no);
      }
      renderLessonCardsList();
      onSessionDataChanged();
      const curr = getCurrentSession();
      updateSessionLessonAttachUI(curr);
    });

    container.appendChild(label);
  });
}

/**
 * 교안 쪽 범위 문자열을 파싱하여 1-base 쪽 번호 배열을 반환 (순수 함수)
 * @param {string} text 예: "3-12, 15", "3, 5-7", "8-3"
 * @param {number} total 전체 쪽수
 * @returns {number[] | { error: string }} 성공 시 1-base 오름차순 중복제거 배열, 실패 시 { error }
 */
function parsePageRange(text, total) {
  if (typeof text !== "string" || !text.trim()) {
    return { error: "페이지 범위를 입력하세요." };
  }
  if (!Number.isInteger(total) || total <= 0) {
    return { error: "유효하지 않은 전체 쪽수입니다." };
  }

  const rawTokens = text.split(",");
  const pageSet = new Set();

  for (let rawToken of rawTokens) {
    const token = rawToken.trim();
    if (!token) {
      return { error: "올바른 페이지 번호 형식이 아닙니다." };
    }

    // 단일 숫자: 순수 ASCII 숫자만 허용 [0-9]+
    if (/^[0-9]+$/.test(token)) {
      const num = parseInt(token, 10);
      if (num === 0) {
        return { error: "페이지 번호는 1부터 시작합니다." };
      }
      if (num > total) {
        return { error: `${total}쪽까지만 있습니다.` };
      }
      pageSet.add(num);
    } else if (/^[0-9]+\s*-\s*[0-9]+$/.test(token)) {
      // 범위: [0-9]+\s*-\s*[0-9]+
      const parts = token.split("-").map((s) => s.trim());
      if (parts.length !== 2) {
        return { error: "올바른 범위 형식이 아닙니다." };
      }
      let start = parseInt(parts[0], 10);
      let end = parseInt(parts[1], 10);
      if (start === 0 || end === 0) {
        return { error: "페이지 번호는 1부터 시작합니다." };
      }
      if (start > total || end > total) {
        return { error: `${total}쪽까지만 있습니다.` };
      }
      if (start > end) {
        const tmp = start;
        start = end;
        end = tmp;
      }
      for (let p = start; p <= end; p++) {
        pageSet.add(p);
      }
    } else {
      return { error: "올바른 페이지 번호 형식이 아닙니다. (예: 3-12, 15)" };
    }
  }

  if (pageSet.size === 0) {
    return { error: "선택된 페이지가 없습니다." };
  }

  const arr = Array.from(pageSet).sort((a, b) => a - b);
  arr.pages = arr;
  return arr;
}
if (typeof window !== "undefined") {
  window.parsePageRange = parsePageRange;
  window.getAppState = () => appState;
}

async function renderLessonPagesGrid(lesson) {
  const grid = document.getElementById("lesson-pages-grid");
  const countEl = document.getElementById("lesson-pages-count");
  const spanMsg = document.getElementById("lesson-range-msg");
  if (spanMsg) spanMsg.textContent = "";
  if (!grid) return;

  const pages = lesson.pages || [];
  const incCount = pages.filter((p) => p.include).length;
  if (countEl) countEl.textContent = `${incCount}/${pages.length}`;

  grid.innerHTML = "";
  if (pages.length === 0) {
    grid.innerHTML = `<div class="empty-hint" style="grid-column: 1 / -1; padding: 20px;">등록된 페이지가 없습니다. [PDF 교체]를 눌러 페이지를 등록하세요.</div>`;
    return;
  }

  for (let idx = 0; idx < pages.length; idx++) {
    const p = pages[idx];
    const card = document.createElement("div");
    card.className = `lesson-page-card ${p.include ? "" : "excluded"}`;

    const url = await getImageBlobUrl(p.file);

    card.innerHTML = `
      <div class="lesson-page-thumb-box" title="클릭 시 크게 보기">
        <span class="lesson-page-badge">${idx + 1}쪽 ${p.include ? "" : "(미포함)"}</span>
        <img src="${url || ''}" alt="${idx + 1}쪽" loading="lazy">
      </div>
      <div class="lesson-page-ctrl">
        <label>
          <input type="checkbox" class="check-lesson-page-include" data-idx="${idx}" ${p.include ? "checked" : ""}>
          <span>출력 포함</span>
        </label>
      </div>
    `;

    const thumbBox = card.querySelector(".lesson-page-thumb-box");
    thumbBox.addEventListener("click", () => {
      showLessonPagePreview(lesson.title, idx + 1, url);
    });

    const chk = card.querySelector(".check-lesson-page-include");
    chk.addEventListener("change", (e) => {
      e.stopPropagation();
      p.include = chk.checked;
      renderLessonPagesGrid(lesson);
      renderLessonCardsList();
      onSessionDataChanged();
      const curr = getCurrentSession();
      updateSessionLessonAttachUI(curr);
    });

    grid.appendChild(card);
  }
}

function showLessonPagePreview(title, pageNum, imgUrl) {
  const modal = document.getElementById("modal-lesson-preview");
  const titleEl = document.getElementById("preview-modal-title");
  const imgEl = document.getElementById("preview-modal-img");
  if (!modal || !imgEl) return;

  if (titleEl) titleEl.textContent = `${title || "교안"} - ${pageNum}쪽 크게 보기`;
  imgEl.src = imgUrl || "";
  modal.style.display = "flex";
}

function initLessonsTabEvents() {
  const btnAdd = document.getElementById("btn-add-lesson-pdf");
  const inputAdd = document.getElementById("input-lesson-pdf");
  const dropzone = document.getElementById("lessons-dropzone");

  const openImportModalForFile = (file, isReplace = false) => {
    pendingImportFile = file;
    pendingImportIsReplace = isReplace;

    const modal = document.getElementById("modal-lesson-import");
    const titleInput = document.getElementById("import-lesson-title");
    const progressBox = document.getElementById("import-progress-box");
    const excludeFirstChk = document.getElementById("check-import-exclude-first");
    const rotateChk = document.getElementById("check-import-rotate-landscape");
    const worksList = document.getElementById("import-works-list");

    if (!modal) return;

    if (progressBox) progressBox.style.display = "none";
    if (excludeFirstChk) excludeFirstChk.checked = true; // 기본 ON (사용자 요구)
    if (rotateChk) rotateChk.checked = false;

    // 제목 제안
    if (titleInput) {
      if (isReplace) {
        const currLesson = (appState.lessons || []).find((l) => l.id === selectedLessonId);
        titleInput.value = currLesson?.title || file.name.replace(/\.[^/.]+$/, "");
        titleInput.disabled = true;
      } else {
        titleInput.value = file.name.replace(/\.[^/.]+$/, "");
        titleInput.disabled = false;
      }
    }

    // 초기 연결 공종 선택 목록 (비계 26번 기본 제안)
    if (worksList && specialEduData && Array.isArray(specialEduData.works)) {
      worksList.innerHTML = "";
      specialEduData.works.forEach((w) => {
        const label = document.createElement("label");
        label.style.display = "flex";
        label.style.alignItems = "center";
        label.style.gap = "6px";
        label.style.fontSize = "11.5px";
        label.style.padding = "2px 0";
        label.style.cursor = "pointer";

        // 비계(26)는 신규 등록 시 기본 체크 안내
        const isDefaultChecked = (!isReplace && w.no === 26);
        label.innerHTML = `
          <input type="checkbox" class="check-import-work" value="${w.no}" ${isDefaultChecked ? "checked" : ""}>
          <span>${w.label}</span>
        `;
        worksList.appendChild(label);
      });
    }

    modal.style.display = "flex";
  };

  if (btnAdd && inputAdd) {
    btnAdd.addEventListener("click", () => inputAdd.click());
    inputAdd.addEventListener("change", (e) => {
      if (e.target.files && e.target.files.length > 0) {
        const file = e.target.files[0];
        if (!file.name.toLowerCase().endsWith(".pdf")) {
          alert("PDF 파일만 등록할 수 있습니다.");
          inputAdd.value = "";
          return;
        }
        openImportModalForFile(file, false);
      }
      inputAdd.value = "";
    });
  }

  // 드롭존
  if (dropzone) {
    dropzone.addEventListener("click", () => {
      if (inputAdd) inputAdd.click();
    });
    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.classList.add("dragover");
    });
    dropzone.addEventListener("dragleave", () => {
      dropzone.classList.remove("dragover");
    });
    dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove("dragover");
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const file = e.dataTransfer.files[0];
        if (!file.name.toLowerCase().endsWith(".pdf")) {
          alert("PDF 파일만 등록할 수 있습니다.");
          return;
        }
        openImportModalForFile(file, false);
      }
    });
  }

  // PDF 교체 버튼
  const btnReplace = document.getElementById("btn-replace-lesson-pdf");
  const inputReplace = document.getElementById("input-replace-lesson-pdf");
  if (btnReplace && inputReplace) {
    btnReplace.addEventListener("click", () => inputReplace.click());
    inputReplace.addEventListener("change", (e) => {
      if (e.target.files && e.target.files.length > 0) {
        const file = e.target.files[0];
        if (!file.name.toLowerCase().endsWith(".pdf")) {
          alert("PDF 파일만 등록할 수 있습니다.");
          inputReplace.value = "";
          return;
        }
        openImportModalForFile(file, true);
      }
      inputReplace.value = "";
    });
  }

  // 가져오기 모달 확인/취소
  const btnCancelImport = document.getElementById("btn-cancel-import");
  const btnCloseImportModal = document.getElementById("btn-close-import-modal");
  const modalImport = document.getElementById("modal-lesson-import");
  const closeModal = () => {
    if (modalImport) modalImport.style.display = "none";
    pendingImportFile = null;
    pendingImportIsReplace = false;
  };

  if (btnCancelImport) btnCancelImport.addEventListener("click", closeModal);
  if (btnCloseImportModal) btnCloseImportModal.addEventListener("click", closeModal);

  const btnConfirmImport = document.getElementById("btn-confirm-import");
  if (btnConfirmImport) {
    btnConfirmImport.addEventListener("click", async () => {
      if (!pendingImportFile) return;

      const titleInput = document.getElementById("import-lesson-title");
      const title = (titleInput?.value || "").trim() || "교안 자료";
      const excludeFirst = document.getElementById("check-import-exclude-first")?.checked === true;
      const rotateLandscape = document.getElementById("check-import-rotate-landscape")?.checked === true;

      const checkedWorks = [];
      document.querySelectorAll(".check-import-work:checked").forEach((chk) => {
        checkedWorks.push(parseInt(chk.value, 10));
      });

      const progressBox = document.getElementById("import-progress-box");
      const progressText = document.getElementById("import-progress-text");
      const progressBar = document.getElementById("import-progress-bar");
      if (progressBox) progressBox.style.display = "block";
      btnConfirmImport.disabled = true;

      const isReplace = pendingImportIsReplace;
      const targetLessonId = isReplace ? selectedLessonId : `lesson_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      try {
        setStatus("PDF 페이지 변환 중...");
        const savedPages = await convertPdfToLessonPages(
          pendingImportFile,
          targetLessonId,
          { excludeFirst, rotateLandscape },
          (curr, total) => {
            if (progressText) progressText.textContent = `${curr} / ${total} 쪽 변환 및 저장 중...`;
            if (progressBar) progressBar.style.width = `${Math.round((curr / total) * 100)}%`;
          }
        );

        if (!Array.isArray(appState.lessons)) appState.lessons = [];

        if (isReplace) {
          const lesson = appState.lessons.find((l) => l.id === targetLessonId);
          if (lesson) {
            // 이전 파일들 정리 (Red Team 고아 파일 방어)
            const oldPages = lesson.pages || [];
            for (const op of oldPages) {
              try { await tauriInvoke("delete_image", { name: op.file }); } catch (_) { }
            }
            lesson.pages = savedPages;
          }
        } else {
          const newLesson = {
            id: targetLessonId,
            title: title,
            works: checkedWorks,
            pages: savedPages,
            addedAt: new Date().toISOString()
          };
          appState.lessons.push(newLesson);
          selectedLessonId = newLesson.id;
        }

        await tauriInvoke("save_state", { json: JSON.stringify(appState, null, 2) });
        closeModal();
        await renderLessonsTab();
        await renderAllPreviews();
        const currSession = getCurrentSession();
        updateSessionLessonAttachUI(currSession);
        setStatus("교안 PDF 가져오기 완료");
      } catch (err) {
        alert("PDF 변환 실패: " + err.message);
        setStatus("PDF 변환 실패", true);
      } finally {
        btnConfirmImport.disabled = false;
      }
    });
  }

  // 교안 삭제
  const btnDelete = document.getElementById("btn-delete-lesson");
  if (btnDelete) {
    btnDelete.addEventListener("click", async () => {
      const lesson = (appState.lessons || []).find((l) => l.id === selectedLessonId);
      if (!lesson) return;
      if (!confirm(`교안 '${lesson.title}'을(를) 삭제하시겠습니까?\n등록된 모든 페이지 이미지가 삭제됩니다.`)) return;

      try {
        setStatus("교안 삭제 중...");
        for (const p of (lesson.pages || [])) {
          try { await tauriInvoke("delete_image", { name: p.file }); } catch (_) { }
        }

        // 모든 세션의 lessonSelected에서 제거
        (appState.sessions || []).forEach((s) => {
          if (Array.isArray(s.lessonSelected)) {
            s.lessonSelected = s.lessonSelected.filter((id) => id !== lesson.id);
          }
        });

        appState.lessons = appState.lessons.filter((l) => l.id !== lesson.id);
        selectedLessonId = null;

        await tauriInvoke("save_state", { json: JSON.stringify(appState, null, 2) });
        await renderLessonsTab();
        await renderAllPreviews();
        const currSession = getCurrentSession();
        updateSessionLessonAttachUI(currSession);
        setStatus("교안 삭제 완료");
      } catch (err) {
        alert("교안 삭제 실패: " + err);
        setStatus("교안 삭제 실패", true);
      }
    });
  }

  // 교안 이름 변경
  const titleInput = document.getElementById("input-lesson-title");
  if (titleInput) {
    const updateTitle = () => {
      const lesson = (appState.lessons || []).find((l) => l.id === selectedLessonId);
      if (!lesson) return;
      const newTitle = titleInput.value.trim() || "무제 교안";
      if (lesson.title !== newTitle) {
        lesson.title = newTitle;
        renderLessonCardsList();
        onSessionDataChanged();
        const curr = getCurrentSession();
        updateSessionLessonAttachUI(curr);
      }
    };
    titleInput.addEventListener("change", updateTitle);
    titleInput.addEventListener("blur", updateTitle);
  }

  // 공종 검색 인풋
  const searchWorks = document.getElementById("input-lesson-works-search");
  if (searchWorks) {
    searchWorks.addEventListener("input", () => {
      const lesson = (appState.lessons || []).find((l) => l.id === selectedLessonId);
      if (lesson) renderLessonWorksSelector(lesson);
    });
  }

  // 일괄 선택/해제/첫 페이지만 제외 버튼
  const btnSelectAll = document.getElementById("btn-lesson-select-all");
  if (btnSelectAll) {
    btnSelectAll.addEventListener("click", () => {
      const lesson = (appState.lessons || []).find((l) => l.id === selectedLessonId);
      if (!lesson || !lesson.pages) return;
      lesson.pages.forEach((p) => (p.include = true));
      renderLessonPagesGrid(lesson);
      renderLessonCardsList();
      onSessionDataChanged();
      const curr = getCurrentSession();
      updateSessionLessonAttachUI(curr);
    });
  }

  const btnUnselectAll = document.getElementById("btn-lesson-unselect-all");
  if (btnUnselectAll) {
    btnUnselectAll.addEventListener("click", () => {
      const lesson = (appState.lessons || []).find((l) => l.id === selectedLessonId);
      if (!lesson || !lesson.pages) return;
      lesson.pages.forEach((p) => (p.include = false));
      renderLessonPagesGrid(lesson);
      renderLessonCardsList();
      onSessionDataChanged();
      const curr = getCurrentSession();
      updateSessionLessonAttachUI(curr);
    });
  }

  const btnExcludeFirst = document.getElementById("btn-lesson-exclude-first");
  if (btnExcludeFirst) {
    btnExcludeFirst.addEventListener("click", () => {
      const lesson = (appState.lessons || []).find((l) => l.id === selectedLessonId);
      if (!lesson || !lesson.pages) return;
      lesson.pages.forEach((p, idx) => {
        p.include = (idx !== 0);
      });
      renderLessonPagesGrid(lesson);
      renderLessonCardsList();
      onSessionDataChanged();
      const curr = getCurrentSession();
      updateSessionLessonAttachUI(curr);
    });
  }

  // 교안 쪽 범위 일괄 선택/제외 핸들러
  const inputLessonRange = document.getElementById("input-lesson-page-range");
  const btnLessonRangeInclude = document.getElementById("btn-lesson-range-include");
  const btnLessonRangeExclude = document.getElementById("btn-lesson-range-exclude");
  const spanLessonRangeMsg = document.getElementById("lesson-range-msg");

  function applyLessonPageRange(isInclude) {
    if (spanLessonRangeMsg) spanLessonRangeMsg.textContent = "";
    const lesson = (appState.lessons || []).find((l) => l.id === selectedLessonId);
    if (!lesson || !lesson.pages || lesson.pages.length === 0) return;

    const raw = inputLessonRange ? inputLessonRange.value : "";
    const res = parsePageRange(raw, lesson.pages.length);
    if (!Array.isArray(res) || res.error) {
      if (spanLessonRangeMsg) {
        spanLessonRangeMsg.textContent = (res && res.error) ? res.error : "올바른 범위를 입력하세요.";
      }
      return;
    }

    if (spanLessonRangeMsg) spanLessonRangeMsg.textContent = "";
    const targetPages = new Set(res);
    lesson.pages.forEach((p, idx) => {
      const pageNum = idx + 1;
      if (targetPages.has(pageNum)) {
        p.include = isInclude;
      }
    });

    renderLessonPagesGrid(lesson);
    renderLessonCardsList();
    onSessionDataChanged();
    const curr = getCurrentSession();
    updateSessionLessonAttachUI(curr);
  }

  if (btnLessonRangeInclude) {
    btnLessonRangeInclude.addEventListener("click", () => applyLessonPageRange(true));
  }
  if (btnLessonRangeExclude) {
    btnLessonRangeExclude.addEventListener("click", () => applyLessonPageRange(false));
  }
  if (inputLessonRange) {
    inputLessonRange.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
      }
    });
  }

  // 미리보기 모달 닫기
  const modalPreview = document.getElementById("modal-lesson-preview");
  const btnClosePreview = document.getElementById("btn-close-preview-modal");
  if (btnClosePreview && modalPreview) {
    btnClosePreview.addEventListener("click", () => {
      modalPreview.style.display = "none";
    });
    modalPreview.addEventListener("click", (e) => {
      if (e.target === modalPreview) {
        modalPreview.style.display = "none";
      }
    });
  }
}

// ==========================================================================
// NW-17: 데이터 백업 및 복원 관리
// ==========================================================================

let restoreTargetFolder = "";

// 바이트 단위 포맷팅 헬퍼
function formatBackupBytes(bytes) {
  if (typeof bytes !== "number" || isNaN(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

// 마지막 백업 시각 라벨 갱신
function updateLastBackupLabel() {
  const label = document.getElementById("label-last-backup-time");
  if (!label) return;
  const last = appState.settings?.lastBackupAt;
  if (!last) {
    label.textContent = "기록 없음";
    return;
  }
  try {
    const d = new Date(last);
    if (isNaN(d.getTime())) {
      label.textContent = last;
      return;
    }
    const pad = (n) => String(n).padStart(2, "0");
    label.textContent = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  } catch (e) {
    label.textContent = last;
  }
}

// 백업 상태 메시지 표시
function setBackupStatus(msg, isError = false) {
  const el = document.getElementById("backup-status-msg");
  if (!el) return;
  if (!msg) {
    el.style.display = "none";
    el.textContent = "";
    return;
  }
  el.style.display = "inline";
  el.style.color = isError ? "#dc2626" : "#2563eb";
  el.textContent = msg;
}

// 백업 목록 테이블 동적 렌더링
async function renderBackupListUI() {
  const container = document.getElementById("backup-list-container");
  if (!container) return;

  const destRoot = appState.settings?.backupDir || "";
  try {
    const list = await tauriInvoke("list_backups", { destRoot });
    if (!Array.isArray(list) || list.length === 0) {
      container.innerHTML = '<p class="empty-hint" style="text-align: center; padding: 16px; color: var(--text-muted);">보관된 백업이 없습니다.</p>';
      return;
    }

    let html = `
      <table class="backup-table">
        <thead>
          <tr>
            <th>백업 일시</th>
            <th>폴더명</th>
            <th style="text-align: right;">파일 수</th>
            <th style="text-align: right;">크기</th>
            <th style="text-align: center; width: 80px;">관리</th>
          </tr>
        </thead>
        <tbody>
    `;

    list.forEach((b) => {
      html += `
        <tr>
          <td><strong>${escapeHtml(b.created_at || b.folder_name)}</strong></td>
          <td style="color: #64748b; font-family: monospace; font-size: 0.78rem;">${escapeHtml(b.folder_name)}</td>
          <td style="text-align: right;"><span class="backup-badge-count">${b.file_count}개</span></td>
          <td style="text-align: right; color: #475569;">${escapeHtml(formatBackupBytes(b.total_bytes))}</td>
          <td style="text-align: center;">
            <button type="button" class="btn-restore-action" data-folder="${escapeHtml(b.folder_name)}">복원</button>
          </td>
        </tr>
      `;
    });

    html += `</tbody></table>`;
    container.innerHTML = html;

    // 복원 버튼 클릭 이벤트 연결
    container.querySelectorAll(".btn-restore-action").forEach((btn) => {
      btn.addEventListener("click", () => {
        const folder = btn.getAttribute("data-folder");
        if (folder) openRestoreConfirmModal(folder);
      });
    });
  } catch (err) {
    console.warn("[renderBackupListUI 에러]:", err);
    container.innerHTML = `<p class="empty-hint" style="text-align: center; padding: 16px; color: #dc2626;">백업 목록을 불러올 수 없습니다: ${escapeHtml(err)}</p>`;
  }
}

// 복원 확인 모달 열기
function openRestoreConfirmModal(folderName) {
  restoreTargetFolder = folderName;
  const modal = document.getElementById("modal-restore-confirm");
  const targetLabel = document.getElementById("restore-target-name");
  if (targetLabel) targetLabel.textContent = folderName;
  if (modal) modal.style.display = "flex";
}

// 복원 확인 모달 닫기
function closeRestoreConfirmModal() {
  restoreTargetFolder = "";
  const modal = document.getElementById("modal-restore-confirm");
  if (modal) modal.style.display = "none";
}

// 수동 백업 수행 ("지금 백업" 버튼)
async function handleBackupNow() {
  const btn = document.getElementById("btn-backup-now");
  if (btn) btn.disabled = true;
  setBackupStatus("백업 복사 진행 중...");

  const destRoot = appState.settings?.backupDir || "";
  try {
    const res = await tauriInvoke("backup_now", { destRoot });
    appState.settings.lastBackupAt = new Date().toISOString();
    await tauriInvoke("save_state", { json: JSON.stringify(appState, null, 2) });
    updateLastBackupLabel();
    await renderBackupListUI();
    setBackupStatus(`백업 완료 (${res.file_count}개 파일, ${formatBackupBytes(res.total_bytes)})`);
    setTimeout(() => setBackupStatus(""), 4000);
  } catch (err) {
    console.error("수동 백업 실패:", err);
    setBackupStatus(`백업 실패: ${err}`, true);
  } finally {
    if (btn) btn.disabled = false;
  }
}

function reloadApp() {
  window.location.reload();
}

// 복원 수행
async function handleConfirmRestore() {
  if (!restoreTargetFolder) return;
  const destRoot = appState.settings?.backupDir || "";
  const folder = restoreTargetFolder;

  const btnConfirm = document.getElementById("btn-confirm-restore");
  if (btnConfirm) {
    btnConfirm.disabled = true;
    btnConfirm.textContent = "복원 중...";
  }

  try {
    await tauriInvoke("restore_backup", { destRoot, backupFolderName: folder });
    closeRestoreConfirmModal();
    alert("선택한 백업으로 복원이 완료되었습니다.\n애플리케이션을 새로고침합니다.");
    reloadApp();
  } catch (err) {
    console.error("복원 실패:", err);
    alert("복원 실패: " + err);
    if (btnConfirm) {
      btnConfirm.disabled = false;
      btnConfirm.textContent = "복원 진행";
    }
  }
}

// 자동 백업 필요 여부 판별 (24시간 경과 확인)
function isAutoBackupNeeded() {
  if (appState.settings?.autoBackup === false) return false;
  const last = appState.settings?.lastBackupAt;
  if (!last) return true;
  try {
    const lastTime = new Date(last).getTime();
    if (isNaN(lastTime)) return true;
    return Date.now() - lastTime >= 24 * 60 * 60 * 1000;
  } catch (e) {
    return true;
  }
}

// 앱 실행 시 하루 1회 자동 백업 (24시간 경과 확인)
async function checkAndRunAutoBackup() {
  if (!isAutoBackupNeeded()) return false;

  // 비동기 백그라운드 수행 (UI 차단 없음)
  return new Promise((resolve) => {
    setTimeout(async () => {
      if (!isAutoBackupNeeded()) {
        resolve(false);
        return;
      }
      const destRoot = appState.settings?.backupDir || "";
      try {
        const res = await tauriInvoke("backup_now", { destRoot });
        appState.settings.lastBackupAt = new Date().toISOString();
        await tauriInvoke("save_state", { json: JSON.stringify(appState, null, 2) });
        updateLastBackupLabel();
        renderBackupListUI();
        console.log("[자동 백업 완료]:", res);
        resolve(true);
      } catch (err) {
        console.warn("[자동 백업 비차단 알림]: 백업 실패 -", err);
        setBackupStatus(`자동 백업 실패: ${err}`, true);
        resolve(false);
      }
    }, 1000);
  });
}

// 백업 이벤트 초기화
function initBackupEvents() {
  const btnBackupNow = document.getElementById("btn-backup-now");
  if (btnBackupNow) {
    btnBackupNow.addEventListener("click", handleBackupNow);
  }

  const btnRefresh = document.getElementById("btn-refresh-backups");
  if (btnRefresh) {
    btnRefresh.addEventListener("click", () => {
      renderBackupListUI();
    });
  }

  const btnCloseModal = document.getElementById("btn-close-restore-modal");
  if (btnCloseModal) {
    btnCloseModal.addEventListener("click", closeRestoreConfirmModal);
  }

  const btnCancelRestore = document.getElementById("btn-cancel-restore");
  if (btnCancelRestore) {
    btnCancelRestore.addEventListener("click", closeRestoreConfirmModal);
  }

  const btnConfirmRestore = document.getElementById("btn-confirm-restore");
  if (btnConfirmRestore) {
    btnConfirmRestore.addEventListener("click", handleConfirmRestore);
  }

  const modalRestore = document.getElementById("modal-restore-confirm");
  if (modalRestore) {
    modalRestore.addEventListener("click", (e) => {
      if (e.target === modalRestore) closeRestoreConfirmModal();
    });
  }
}

// ==========================================================================
// NW-24: 세션 저장 파일(.nwsession) 내보내기 / 불러오기
// ==========================================================================
function guessImageMime(fileName) {
  const lower = String(fileName || "").toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return "image/png";
}

function uint8ToBase64(bytes) {
  const u8 = (bytes instanceof Uint8Array) ? bytes : new Uint8Array(bytes);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < u8.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, u8.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function dataUrlToUint8Array(dataUrl) {
  const commaIdx = dataUrl.indexOf(",");
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function readImageAsDataUrl(fileName) {
  if (!fileName) throw new Error("파일명이 비어 있습니다.");
  if (window.__MOCK_IMAGES__ && typeof window.__MOCK_IMAGES__[fileName] === "string") {
    const mockUrl = window.__MOCK_IMAGES__[fileName];
    if (/^data:image\/(png|jpeg|webp);base64,/.test(mockUrl)) {
      return mockUrl;
    }
  }
  const bytes = await tauriInvoke("read_image", { name: fileName });
  if (!bytes || (Array.isArray(bytes) && bytes.length === 0) || (bytes instanceof Uint8Array && bytes.byteLength === 0)) {
    throw new Error(`이미지를 읽을 수 없습니다: ${fileName}`);
  }
  const b64 = uint8ToBase64(bytes);
  return `data:${guessImageMime(fileName)};base64,${b64}`;
}

async function buildSessionPackage(session) {
  if (!session || typeof session !== "object") {
    throw new Error("유효한 세션이 없습니다.");
  }

  const sessionCopy = JSON.parse(JSON.stringify(session));
  const selectedLessonIds = Array.isArray(sessionCopy.lessonSelected) ? sessionCopy.lessonSelected : [];
  const lessonsCopy = (appState.lessons || [])
    .filter((l) => selectedLessonIds.includes(l.id))
    .map((l) => JSON.parse(JSON.stringify(l)));

  // NW-32: 세션이 참조하는 사용자 추가 첨부 서식(id >= 1001) 수집
  const usedCustomIds = new Set();
  if (Array.isArray(sessionCopy.selectedAttaches)) {
    sessionCopy.selectedAttaches.forEach((id) => { if (typeof id === "number" && id >= 1001) usedCustomIds.add(id); });
  }
  if (Array.isArray(sessionCopy.attachOverlays)) {
    sessionCopy.attachOverlays.forEach((ov) => { if (ov && typeof ov.page === "number" && ov.page >= 1001) usedCustomIds.add(ov.page); });
  }
  const customAttachesCopy = (appState.customAttaches || [])
    .filter((a) => usedCustomIds.has(a.id))
    .map((a) => JSON.parse(JSON.stringify(a)));

  const settingsStamps = {};
  if (appState.stamps && typeof appState.stamps === "object") {
    for (const slot of ["charge", "safety", "director"]) {
      if (typeof appState.stamps[slot] === "string" && appState.stamps[slot].trim()) {
        settingsStamps[slot] = appState.stamps[slot].trim();
      }
    }
  }

  // 실제 참조하는 이미지 파일명 중복 없이 수집
  const refFiles = new Set();
  if (Array.isArray(sessionCopy.photos)) {
    sessionCopy.photos.forEach((p) => { if (p && typeof p === "string") refFiles.add(p); });
  }
  if (Array.isArray(sessionCopy.attachOverlays)) {
    sessionCopy.attachOverlays.forEach((ov) => {
      if (ov && ov.type !== "text" && typeof ov.imageFile === "string" && ov.imageFile) refFiles.add(ov.imageFile);
    });
  }
  if (sessionCopy.evidence && Array.isArray(sessionCopy.evidence.items)) {
    sessionCopy.evidence.items.forEach((it) => {
      if (it && typeof it.file === "string" && it.file) refFiles.add(it.file);
      if (it && typeof it.srcFile === "string" && it.srcFile) refFiles.add(it.srcFile);
    });
  }
  lessonsCopy.forEach((l) => {
    if (Array.isArray(l.pages)) {
      l.pages.forEach((p) => {
        if (p && typeof p.file === "string" && p.file) refFiles.add(p.file);
      });
    }
  });
  customAttachesCopy.forEach((a) => {
    if (a && typeof a.file === "string" && a.file) refFiles.add(a.file);
  });
  Object.values(settingsStamps).forEach((fname) => {
    if (fname) refFiles.add(fname);
  });

  const images = {};
  const missing = [];
  for (const fname of refFiles) {
    try {
      images[fname] = await readImageAsDataUrl(fname);
    } catch (_) {
      missing.push(fname);
    }
  }

  const appVerEl = document.querySelector(".app-version");
  const appVer = appVerEl ? appVerEl.textContent.trim().replace(/^v/, "") : "0.3.4";
  const siteTitle = sessionCopy.siteName || appState.settings?.siteName || "현장";
  const eduLabel = sessionCopy.eduType === "special"
    ? "특별교육"
    : (sessionCopy.eduType === "workchange" ? "작업변경" : (sessionCopy.eduType === "regular" ? "근로자정기" : (sessionCopy.eduType === "contractor" ? "특수형태" : (sessionCopy.eduType === "supervisor" ? "관리감독자" : "신규채용자"))));

  const selectedAttendeeIds = Array.isArray(sessionCopy.attendeeIds) ? sessionCopy.attendeeIds : [];
  const rosterCopy = (appState.workers || [])
    .filter((w) => selectedAttendeeIds.includes(w.id))
    .map((w) => ({ id: w.id, name: w.name, job: w.job || "" }));

  return {
    format: "newworker-session",
    version: 1,
    appVersion: appVer,
    savedAt: new Date().toISOString(),
    title: `${siteTitle} ${sessionCopy.date || ""} ${eduLabel}`.trim(),
    session: sessionCopy,
    roster: rosterCopy,
    lessons: lessonsCopy,
    customAttaches: customAttachesCopy,
    settingsStamps,
    images,
    missing
  };
}

function validateSessionPackage(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { ok: false, error: "올바른 JSON 객체 형식이 아닙니다." };
  }
  if (obj.format !== "newworker-session") {
    return { ok: false, error: "newworker 세션 파일(.nwsession) 형식이 아닙니다." };
  }
  if (typeof obj.version !== "number" || !Number.isInteger(obj.version) || obj.version !== 1) {
    return { ok: false, error: `지원하지 않는 패키지 버전(${obj.version})입니다.` };
  }
  if (!obj.session || typeof obj.session !== "object" || Array.isArray(obj.session)) {
    return { ok: false, error: "세션 데이터가 누락되었습니다." };
  }
  if (typeof obj.session.eduType !== "string" || !["newhire", "workchange", "contractor", "regular", "supervisor", "special"].includes(obj.session.eduType)) {
    return { ok: false, error: "세션 교육 종류(eduType)가 올바르지 않습니다." };
  }
  if (obj.session.showExtra !== undefined && typeof obj.session.showExtra !== "boolean") {
    return { ok: false, error: "세션 기타 현장 추가 출력 여부(showExtra) 형식이 올바르지 않습니다." };
  }
  if (obj.session.contractorSpecial !== undefined && typeof obj.session.contractorSpecial !== "boolean") {
    return { ok: false, error: "세션 특수형태근로종사자 특별교육 표시 여부(contractorSpecial) 형식이 올바르지 않습니다." };
  }
  if (obj.session.msdsExtra !== undefined && (typeof obj.session.msdsExtra !== "string" || obj.session.msdsExtra.length > 1000)) {
    return { ok: false, error: "MSDS [기타물질] 문구 형식이 올바르지 않거나 1000자를 초과했습니다." };
  }
  if (obj.session.attendeeIds !== undefined) {
    if (!Array.isArray(obj.session.attendeeIds) || obj.session.attendeeIds.length > 500 || obj.session.attendeeIds.some((id) => typeof id !== "string")) {
      return { ok: false, error: "세션 참석자 ID 목록(attendeeIds) 형식이 올바르지 않습니다." };
    }
  }
  if (obj.session.includeRoster !== undefined && typeof obj.session.includeRoster !== "boolean") {
    return { ok: false, error: "세션 참석자 명단 출력 여부(includeRoster) 형식이 올바르지 않습니다." };
  }
  if (obj.session.rosterExtraBlank !== undefined && (!Number.isInteger(obj.session.rosterExtraBlank) || obj.session.rosterExtraBlank < 0 || obj.session.rosterExtraBlank > 30)) {
    return { ok: false, error: "세션 수기 기재용 빈 줄(rosterExtraBlank, 0~30)이 올바르지 않습니다." };
  }
  if (obj.session.workerClass !== undefined && !["daily", "short", "other"].includes(obj.session.workerClass)) {
    return { ok: false, error: "세션 근로자 대상 구분(workerClass)이 올바르지 않습니다." };
  }
  if (obj.session.regularClass !== undefined && !["other", "office", "sales"].includes(obj.session.regularClass)) {
    return { ok: false, error: "세션 정기교육 대상 구분(regularClass)이 올바르지 않습니다." };
  }
  if (obj.session.shortTermWork !== undefined && typeof obj.session.shortTermWork !== "boolean") {
    return { ok: false, error: "세션 단기간·간헐적 작업 여부(shortTermWork) 형식이 올바르지 않습니다." };
  }
  if (obj.session.skipEduHoursCheck !== undefined && typeof obj.session.skipEduHoursCheck !== "boolean") {
    return { ok: false, error: "세션 교육시간 점검 건너뛰기 여부(skipEduHoursCheck)가 올바르지 않습니다." };
  }
  if (obj.roster !== undefined) {
    if (!Array.isArray(obj.roster) || obj.roster.length > 500) {
      return { ok: false, error: "참석자 명단(roster) 목록 형식이 올바르지 않습니다." };
    }
    for (const rw of obj.roster) {
      if (!rw || typeof rw !== "object" || typeof rw.id !== "string" || !rw.id.trim()) {
        return { ok: false, error: "참석자 명단 항목 ID가 올바르지 않습니다." };
      }
      if (typeof rw.name !== "string" || !rw.name.trim() || rw.name.trim().length > 20) {
        return { ok: false, error: "참석자 명단 성명(1~20자)이 올바르지 않습니다." };
      }
      if (rw.job !== undefined && (typeof rw.job !== "string" || rw.job.trim().length > 20)) {
        return { ok: false, error: "참석자 명단 직종(20자 이하)이 올바르지 않습니다." };
      }
    }
  }
  if (obj.session.attachOverlays !== undefined) {
    if (!Array.isArray(obj.session.attachOverlays)) {
      return { ok: false, error: "첨부 오버레이 목록 형식이 올바르지 않습니다." };
    }
    for (const ov of obj.session.attachOverlays) {
      if (!ov || typeof ov !== "object") {
        return { ok: false, error: "첨부 오버레이 항목 형식이 올바르지 않습니다." };
      }
      if (ov.type === "text") {
        if (typeof ov.text !== "string" || ov.text.length > 200) {
          return { ok: false, error: "글상자 내용 형식이 올바르지 않거나 200자를 초과했습니다." };
        }
        if (ov.fontSize !== undefined && (typeof ov.fontSize !== "number" || !Number.isFinite(ov.fontSize) || ov.fontSize < 0.8 || ov.fontSize > 6.0)) {
          return { ok: false, error: "글상자 글씨 크기(0.8~6.0)가 올바르지 않습니다." };
        }
        if (ov.align !== undefined && !["left", "center", "right"].includes(ov.align)) {
          return { ok: false, error: "글상자 정렬 값이 올바르지 않습니다." };
        }
        if (!Number.isFinite(ov.x) || !Number.isFinite(ov.y) || !Number.isFinite(ov.w)) {
          return { ok: false, error: "글상자 좌표/크기 값이 올바르지 않습니다." };
        }
      }
    }
  }
  if (obj.lessons !== undefined && !Array.isArray(obj.lessons)) {
    return { ok: false, error: "교안 목록 형식이 올바르지 않습니다." };
  }
  if (obj.customAttaches !== undefined) {
    if (!Array.isArray(obj.customAttaches)) {
      return { ok: false, error: "추가 서식 목록 형식이 올바르지 않습니다." };
    }
    const SAFE_ATTACH_RE = /^[A-Za-z0-9._-]+$/;
    const ALLOWED_ATTACH_EXT_RE = /\.(png|jpe?g|webp)$/i;
    for (const a of obj.customAttaches) {
      if (!a || typeof a !== "object" || !Number.isInteger(a.id) || a.id < 1001) {
        return { ok: false, error: "추가 서식 ID가 올바르지 않습니다." };
      }
      if (typeof a.title !== "string" || !a.title.trim() || a.title.length > 60) {
        return { ok: false, error: "추가 서식 제목이 올바르지 않습니다." };
      }
      if (typeof a.file !== "string" || !SAFE_ATTACH_RE.test(a.file) || a.file.includes("..") || !ALLOWED_ATTACH_EXT_RE.test(a.file)) {
        return { ok: false, error: `허용되지 않는 추가 서식 파일명입니다: ${a.file}` };
      }
    }
  }

  const imgs = obj.images;
  if (imgs !== undefined) {
    if (!imgs || typeof imgs !== "object" || Array.isArray(imgs)) {
      return { ok: false, error: "이미지 맵 형식이 올바르지 않습니다." };
    }
    const SAFE_NAME_RE = /^[A-Za-z0-9._-]+$/;
    const ALLOWED_EXT_RE = /\.(png|jpe?g|webp)$/i;
    const DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
    const MAX_TOTAL_BYTES = 200 * 1024 * 1024; // 200MB
    let totalBytes = 0;

    for (const [fname, dataUrl] of Object.entries(imgs)) {
      if (!fname || typeof fname !== "string" || !SAFE_NAME_RE.test(fname) || fname.includes("..") || !ALLOWED_EXT_RE.test(fname)) {
        return { ok: false, error: `허용되지 않는 이미지 파일명입니다: ${fname}` };
      }
      if (typeof dataUrl !== "string" || !DATA_URL_RE.test(dataUrl)) {
        return { ok: false, error: `허용되지 않는 이미지 데이터 형식입니다: ${fname}` };
      }
      totalBytes += Math.floor(dataUrl.length * 0.75);
      if (totalBytes > MAX_TOTAL_BYTES) {
        return { ok: false, error: "세션 파일 용량이 최대 허용치(200MB)를 초과했습니다." };
      }
    }
  }

  return { ok: true };
}

async function importSessionPackage(obj) {
  const val = validateSessionPackage(obj);
  if (!val.ok) {
    throw new Error(val.error);
  }

  const prefix = `imp${Date.now()}_${Math.random().toString(36).slice(2, 6)}_`;
  const nameMap = {};
  const savedFiles = [];
  let restoredCount = 0;

  try {
    const imgEntries = Object.entries(obj.images || {});
    for (const [origName, dataUrl] of imgEntries) {
      const newName = prefix + origName;
      const bytes = dataUrlToUint8Array(dataUrl);
      const savedName = await tauriInvoke("save_image", { name: newName, bytes: Array.from(bytes) });
      const actualName = (typeof savedName === "string" && savedName) ? savedName : newName;
      nameMap[origName] = actualName;
      savedFiles.push(actualName);
      restoredCount++;
    }
  } catch (err) {
    // 롤백: 이미 저장한 이미지 파일들 모두 정리 후 예외 재발생 (세션 추가 안 함)
    for (const sf of savedFiles) {
      try { await tauriInvoke("delete_image", { name: sf }); } catch (_) {}
    }
    throw new Error(`이미지 복원 실패(롤백 완료): ${err.message}`);
  }

  let missingCount = Array.isArray(obj.missing) ? obj.missing.length : 0;
  const remapFile = (oldName) => {
    if (!oldName || typeof oldName !== "string") return "";
    if (nameMap[oldName]) return nameMap[oldName];
    if (!Array.isArray(obj.missing) || !obj.missing.includes(oldName)) {
      missingCount++;
    }
    return "";
  };

  const newSession = JSON.parse(JSON.stringify(obj.session));
  newSession.id = `session_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  // NW-26: 세션 이름 정규화 (빈 문자열이면 자동, 60자 제한, '새 안전교육 회차'는 빈 문자열로)
  if (typeof newSession.name === "string") {
    if (newSession.name.trim() === "새 안전교육 회차") {
      newSession.name = "";
    } else {
      newSession.name = newSession.name.trim().slice(0, 60);
    }
  } else {
    newSession.name = "";
  }
  if (!Array.isArray(newSession.selectedAttaches)) newSession.selectedAttaches = [];
  if (!Array.isArray(newSession.attachOverlays)) newSession.attachOverlays = [];
  if (!Array.isArray(newSession.lessonSelected)) newSession.lessonSelected = [];
  if (typeof newSession.showExtra !== "boolean") newSession.showExtra = true;
  if (typeof newSession.extraNote === "string" && newSession.extraNote.trim() === LEGACY_EXTRA_GUIDE_TEXT) {
    newSession.extraNote = "";
  }
  if (typeof newSession.contractorSpecial !== "boolean") newSession.contractorSpecial = false;
  if (typeof newSession.includeRoster !== "boolean") newSession.includeRoster = false;
  newSession.rosterExtraBlank = (Number.isInteger(newSession.rosterExtraBlank) && newSession.rosterExtraBlank >= 0 && newSession.rosterExtraBlank <= 30)
    ? newSession.rosterExtraBlank
    : 0;
  if (!["daily", "short", "other"].includes(newSession.workerClass)) newSession.workerClass = "daily";
  if (!["other", "office", "sales"].includes(newSession.regularClass)) newSession.regularClass = "other";
  if (typeof newSession.shortTermWork !== "boolean") newSession.shortTermWork = false;
  if (typeof newSession.skipEduHoursCheck !== "boolean") newSession.skipEduHoursCheck = false;

  // NW-42: 패키지 roster 복원 및 근로자 ID 매핑
  if (!Array.isArray(appState.workers)) appState.workers = [];
  const workerIdMap = {};
  for (const impW of (obj.roster || [])) {
    const norm = normalizeWorkerEntry(impW);
    if (!norm) continue;
    const sameId = appState.workers.find((w) => w.id === norm.id);
    if (sameId) {
      if (sameId.name === norm.name && (sameId.job || "") === norm.job) {
        workerIdMap[norm.id] = sameId.id;
      } else if (appState.workers.length < 500) {
        const dupByName = appState.workers.find((w) => w.name === norm.name && (w.job || "") === norm.job);
        if (dupByName) {
          workerIdMap[norm.id] = dupByName.id;
        } else {
          const newWId = `w_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          appState.workers.push({ id: newWId, name: norm.name, job: norm.job });
          workerIdMap[norm.id] = newWId;
        }
      }
    } else {
      const samePerson = appState.workers.find((w) => w.name === norm.name && (w.job || "") === norm.job);
      if (samePerson) {
        workerIdMap[norm.id] = samePerson.id;
      } else if (appState.workers.length < 500) {
        appState.workers.push(norm);
        workerIdMap[norm.id] = norm.id;
      }
    }
  }
  const currentWorkerIds = new Set(appState.workers.map((w) => w.id));
  newSession.attendeeIds = Array.isArray(newSession.attendeeIds)
    ? newSession.attendeeIds.map((id) => workerIdMap[id] || id).filter((id) => typeof id === "string" && currentWorkerIds.has(id)).slice(0, 500)
    : [];
  renderWorkersSettingsUI();

  if (Array.isArray(newSession.photos)) {
    newSession.photos = newSession.photos.map((p) => (p ? remapFile(p) : ""));
  } else {
    newSession.photos = ["", ""];
  }

  newSession.attachOverlays.forEach((ov) => {
    if (!ov || typeof ov !== "object") return;
    if (ov.type === "text") {
      ov.text = typeof ov.text === "string" ? ov.text.slice(0, 200) : "";
      ov.fontSize = clampTextFontSize(ov.fontSize);
      ov.align = normalizeTextAlign(ov.align);
    } else if (ov.imageFile) {
      ov.imageFile = remapFile(ov.imageFile);
    }
  });

  if (newSession.evidence && Array.isArray(newSession.evidence.items)) {
    newSession.evidence.items.forEach((it) => {
      if (it) {
        if (it.file) it.file = remapFile(it.file);
        if (it.srcFile) it.srcFile = remapFile(it.srcFile);
      }
    });
  } else {
    newSession.evidence = { enabled: false, perPage: 4, items: [] };
  }

  // 교안 복원: 같은 id 및 페이지 수 일치 시 재사용, 아니면 새 id 로 추가
  const lessonIdMap = {};
  if (!Array.isArray(appState.lessons)) appState.lessons = [];
  for (const impLesson of (obj.lessons || [])) {
    if (!impLesson || typeof impLesson !== "object") continue;
    const existing = appState.lessons.find((l) =>
      l.id === impLesson.id &&
      Array.isArray(l.pages) && Array.isArray(impLesson.pages) &&
      l.pages.length === impLesson.pages.length
    );
    if (existing) {
      lessonIdMap[impLesson.id] = existing.id;
    } else {
      const clonedLesson = JSON.parse(JSON.stringify(impLesson));
      clonedLesson.id = `lesson_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      clonedLesson.pages = (clonedLesson.pages || []).map((p) => ({
        ...p,
        file: remapFile(p.file)
      }));
      appState.lessons.push(clonedLesson);
      lessonIdMap[impLesson.id] = clonedLesson.id;
    }
  }
  newSession.lessonSelected = newSession.lessonSelected
    .map((lid) => lessonIdMap[lid] || lid)
    .filter((lid) => appState.lessons.some((l) => l.id === lid));

  // NW-32: 추가 서식 복원 및 새 id 재매핑
  const customAttachIdMap = {};
  if (!Array.isArray(appState.customAttaches)) appState.customAttaches = [];
  if (!Number.isInteger(appState.nextCustomAttachId) || appState.nextCustomAttachId < 1001) {
    appState.nextCustomAttachId = 1001;
  }
  for (const impAttach of (obj.customAttaches || [])) {
    if (!impAttach || typeof impAttach !== "object") continue;
    const remappedFile = remapFile(impAttach.file);
    if (!remappedFile) continue;
    const newId = appState.nextCustomAttachId++;
    const safeTitle = typeof impAttach.title === "string" ? impAttach.title.trim().slice(0, 60) : `추가 서식 ${newId}`;
    appState.customAttaches.push({ id: newId, file: remappedFile, title: safeTitle || `추가 서식 ${newId}` });
    customAttachIdMap[impAttach.id] = newId;
  }
  newSession.selectedAttaches = newSession.selectedAttaches
    .map((id) => (id >= 1001 ? customAttachIdMap[id] : id))
    .filter((id) => typeof id === "number");
  newSession.attachOverlays = newSession.attachOverlays
    .map((ov) => {
      if (!ov || typeof ov !== "object") return null;
      if (typeof ov.page === "number" && ov.page >= 1001) {
        const mapped = customAttachIdMap[ov.page];
        if (!mapped) return null;
        return { ...ov, page: mapped };
      }
      return ov;
    })
    .filter(Boolean);

  if (typeof rebuildAttachList === "function") {
    rebuildAttachList();
  }

  appState.sessions.push(newSession);
  appState.currentSessionId = newSession.id;

  updateSessionSelectOptions();
  applyCurrentSessionToForm();
  renderAttachCardsList();
  await renderAttachEditor();
  await renderLessonsTab();
  onSessionDataChanged();

  return { session: newSession, restoredCount, missingCount };
}

function initSessionPackageEvents() {
  const btnExport = document.getElementById("btn-session-export");
  const btnImport = document.getElementById("btn-session-import");
  const inputImport = document.getElementById("input-session-import");

  if (btnExport) {
    btnExport.addEventListener("click", async () => {
      const session = getCurrentSession();
      if (!session) return;

      try {
        setStatus("세션 패키지 생성 중...");
        const pkg = await buildSessionPackage(session);
        const jsonStr = JSON.stringify(pkg);

        if (jsonStr.length > 50 * 1024 * 1024) {
          const mb = (jsonStr.length / (1024 * 1024)).toFixed(1);
          if (!confirm(`세션 파일 예상 크기가 ${mb}MB입니다(50MB 초과). 저장을 계속하시겠습니까?`)) {
            setStatus("세션 저장 취소됨");
            return;
          }
        }

        const dateStr = (session.date || new Date().toISOString().slice(0, 10)).replace(/[\\/:*?"<>|]/g, "-");
        const siteStr = (session.siteName || appState.settings?.siteName || "현장").replace(/[\\/:*?"<>|]/g, "_").trim() || "현장";
        const eduStr = session.eduType === "special"
          ? "특별교육"
          : (session.eduType === "workchange" ? "작업변경" : (session.eduType === "regular" ? "근로자정기" : (session.eduType === "contractor" ? "특수형태" : (session.eduType === "supervisor" ? "관리감독자" : "신규채용"))));
        const suggestedName = `${dateStr}_${siteStr}_${eduStr}.nwsession`;

        if (typeof window.showSaveFilePicker === "function") {
          try {
            const handle = await window.showSaveFilePicker({
              suggestedName,
              types: [{ description: "안전교육 세션 파일", accept: { "application/json": [".nwsession"] } }]
            });
            const writable = await handle.createWritable();
            await writable.write(jsonStr);
            await writable.close();
            const warnTxt = pkg.missing.length > 0 ? ` (누락 이미지 ${pkg.missing.length}장)` : "";
            setStatus(`세션 저장 완료: ${suggestedName}${warnTxt}`, pkg.missing.length > 0);
            return;
          } catch (pickerErr) {
            if (pickerErr && pickerErr.name === "AbortError") {
              setStatus("준비됨");
              return;
            }
          }
        }

        const blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = suggestedName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        const warnTxt = pkg.missing.length > 0 ? ` (누락 이미지 ${pkg.missing.length}장)` : "";
        setStatus(`세션 저장 완료: ${suggestedName}${warnTxt}`, pkg.missing.length > 0);
      } catch (err) {
        setStatus("세션 저장 실패: " + err.message, true);
      }
    });
  }

  if (btnImport && inputImport) {
    btnImport.addEventListener("click", () => {
      inputImport.value = "";
      inputImport.click();
    });

    inputImport.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return; // 취소 시 조용히 종료
      try {
        const text = await file.text();
        let parsed;
        try {
          parsed = JSON.parse(text);
        } catch (_) {
          setStatus("불러오기 실패: 올바른 JSON/세션 파일이 아닙니다.", true);
          return;
        }
        const res = await importSessionPackage(parsed);
        const msg = `새 세션으로 추가되었습니다 (이미지 ${res.restoredCount}장 복원, 누락 ${res.missingCount}장)`;
        setStatus(msg, res.missingCount > 0);
      } catch (err) {
        setStatus("불러오기 실패: " + err.message, true);
      } finally {
        inputImport.value = "";
      }
    });
  }
}

if (typeof window !== "undefined") {
  window.getSessionDisplayName = getSessionDisplayName;
  window.buildSessionPackage = buildSessionPackage;
  window.validateSessionPackage = validateSessionPackage;
  window.importSessionPackage = importSessionPackage;
  window.applyTheme = applyTheme;
  window.resolveEffectiveTheme = resolveEffectiveTheme;
}

// DOM 준비 시 진입
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initApp);
} else {
  initApp();
}

// ==========================================================================
// NW-42: 근로자 명단 관리, 회차별 참석자 선택, A4 참석자 명단 쪽 렌더링
// ==========================================================================
let editingWorkerId = null;

function normalizeWorkerEntry(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = (typeof raw.id === "string" && raw.id.trim()) ? raw.id.trim() : "";
  const name = (typeof raw.name === "string") ? raw.name.trim().slice(0, 20) : "";
  const job = (typeof raw.job === "string") ? raw.job.trim().slice(0, 20) : "";
  if (!id || !name) return null;
  return { id, name, job };
}

function getEduTypeLabelText(session) {
  if (!session) return "신규채용자교육";
  switch (session.eduType) {
    case "regular": return "근로자 정기교육";
    case "supervisor": return "관리감독자교육";
    case "workchange": return "신규채용자교육 (작업내용 변경)";
    case "contractor": return "신규채용자교육 (특수형태근로)";
    case "special":
      return session.contractorSpecial === true
        ? "위험작업 특별교육 (특수형태근로)"
        : "위험작업 특별교육";
    default:
      return "신규채용자교육";
  }
}

function renderWorkersSettingsUI() {
  if (!Array.isArray(appState.workers)) appState.workers = [];
  const tbody = document.getElementById("workers-table-body");
  const badge = document.getElementById("workers-count-badge");
  const dlJobs = document.getElementById("dl-worker-jobs");

  if (badge) {
    badge.textContent = `${appState.workers.length}명 / 500명`;
  }

  if (dlJobs) {
    const jobs = Array.from(new Set(appState.workers.map((w) => (w.job || "").trim()).filter(Boolean)));
    dlJobs.innerHTML = jobs.map((j) => `<option value="${escapeHtml(j)}"></option>`).join("");
  }

  if (!tbody) return;
  if (appState.workers.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="empty-hint" style="text-align: center;">등록된 근로자가 없습니다.</td></tr>`;
    return;
  }

  tbody.innerHTML = appState.workers.map((w, idx) => {
    if (editingWorkerId === w.id) {
      return `
        <tr data-worker-id="${escapeHtml(w.id)}">
          <td>${idx + 1}</td>
          <td><input type="text" class="worker-edit-name" maxlength="20" value="${escapeHtml(w.name)}"></td>
          <td><input type="text" class="worker-edit-job" maxlength="20" list="dl-worker-jobs" value="${escapeHtml(w.job || "")}"></td>
          <td>
            <button type="button" class="btn btn-sm btn-primary btn-worker-save" data-id="${escapeHtml(w.id)}">저장</button>
            <button type="button" class="btn btn-sm btn-secondary btn-worker-cancel">취소</button>
          </td>
        </tr>
      `;
    }
    return `
      <tr data-worker-id="${escapeHtml(w.id)}">
        <td>${idx + 1}</td>
        <td>${escapeHtml(w.name)}</td>
        <td>${escapeHtml(w.job || "-")}</td>
        <td>
          <button type="button" class="btn btn-sm btn-secondary btn-worker-edit" data-id="${escapeHtml(w.id)}">수정</button>
          <button type="button" class="btn btn-sm btn-delete btn-worker-del" data-id="${escapeHtml(w.id)}">삭제</button>
        </td>
      </tr>
    `;
  }).join("");
}

function syncHeadcountFromRoster(session) {
  if (!session) return;
  const validIds = new Set((appState.workers || []).map((w) => w.id));
  const selectedIds = Array.isArray(session.attendeeIds)
    ? session.attendeeIds.filter((id) => validIds.has(id))
    : [];
  session.attendeeIds = selectedIds;

  const headEl = document.getElementById("gapji-headcount");
  const hintEl = document.getElementById("gapji-headcount-auto-hint");
  const sumCount = document.getElementById("gapji-roster-summary-count");
  const selBadge = document.getElementById("gapji-roster-selected-badge");

  if (sumCount) sumCount.textContent = `(선택 ${selectedIds.length}명)`;
  if (selBadge) selBadge.textContent = `선택: ${selectedIds.length}명`;

  if (selectedIds.length >= 1) {
    session.headcount = selectedIds.length;
    if (headEl) {
      headEl.value = selectedIds.length;
      headEl.readOnly = true;
    }
    if (hintEl) hintEl.style.display = "block";
  } else {
    if (headEl) {
      headEl.readOnly = false;
      headEl.value = session.headcount || 6;
    }
    if (hintEl) hintEl.style.display = "none";
  }
}

function renderGapjiRosterSelector(session) {
  const s = session || getCurrentSession();
  if (!s) return;
  const workers = Array.isArray(appState.workers) ? appState.workers : [];
  const emptyHint = document.getElementById("gapji-roster-empty-hint");
  const controlsBox = document.getElementById("gapji-roster-controls");
  const listEl = document.getElementById("gapji-roster-list");
  const incChk = document.getElementById("gapji-includeRoster");
  const blankEl = document.getElementById("gapji-rosterExtraBlank");

  if (incChk) incChk.checked = (s.includeRoster === true);
  if (blankEl) blankEl.value = (Number.isInteger(s.rosterExtraBlank) && s.rosterExtraBlank >= 0) ? s.rosterExtraBlank : 0;

  if (workers.length === 0) {
    if (emptyHint) emptyHint.style.display = "flex";
    if (controlsBox) controlsBox.style.display = "none";
    if (listEl) listEl.innerHTML = "";
  } else {
    if (emptyHint) emptyHint.style.display = "none";
    if (controlsBox) controlsBox.style.display = "block";
    if (listEl) {
      const selectedSet = new Set(Array.isArray(s.attendeeIds) ? s.attendeeIds : []);
      listEl.innerHTML = workers.map((w) => {
        const label = w.job ? `${w.name} (${w.job})` : w.name;
        const checked = selectedSet.has(w.id) ? "checked" : "";
        return `
          <label class="gapji-roster-item" title="${escapeHtml(label)}">
            <input type="checkbox" class="chk-gapji-attendee" value="${escapeHtml(w.id)}" ${checked}>
            <span>${escapeHtml(label)}</span>
          </label>
        `;
      }).join("");
    }
  }

  syncHeadcountFromRoster(s);
}

function initWorkersAndRosterEvents() {
  const nameInput = document.getElementById("worker-input-name");
  const jobInput = document.getElementById("worker-input-job");
  const btnAdd = document.getElementById("btn-add-worker");

  const handleAddWorker = () => {
    if (!Array.isArray(appState.workers)) appState.workers = [];
    if (appState.workers.length >= 500) {
      alert("근로자 명단은 최대 500명까지 등록할 수 있습니다.");
      return;
    }
    const name = (nameInput ? nameInput.value : "").trim().slice(0, 20);
    const job = (jobInput ? jobInput.value : "").trim().slice(0, 20);
    if (!name) {
      alert("성명을 입력해 주세요.");
      if (nameInput) nameInput.focus();
      return;
    }
    const dup = appState.workers.some((w) => w.name === name && (w.job || "") === job);
    if (dup) {
      alert(`이미 동일한 근로자(${name}${job ? " / " + job : ""})가 등록되어 있습니다.`);
      return;
    }
    const newId = `w_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    appState.workers.push({ id: newId, name, job });
    if (nameInput) nameInput.value = "";
    if (jobInput) jobInput.value = "";
    if (nameInput) nameInput.focus();
    renderWorkersSettingsUI();
    renderGapjiRosterSelector(getCurrentSession());
    onSessionDataChanged();
    setStatus(`근로자 추가됨: ${name}`);
  };

  if (btnAdd) btnAdd.addEventListener("click", handleAddWorker);
  [nameInput, jobInput].forEach((el) => {
    if (el) {
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          handleAddWorker();
        }
      });
    }
  });

  const tbody = document.getElementById("workers-table-body");
  if (tbody) {
    tbody.addEventListener("click", (e) => {
      const btnEdit = e.target.closest(".btn-worker-edit");
      const btnDel = e.target.closest(".btn-worker-del");
      const btnSave = e.target.closest(".btn-worker-save");
      const btnCancel = e.target.closest(".btn-worker-cancel");

      if (btnEdit) {
        editingWorkerId = btnEdit.getAttribute("data-id");
        renderWorkersSettingsUI();
      } else if (btnCancel) {
        editingWorkerId = null;
        renderWorkersSettingsUI();
      } else if (btnSave) {
        const id = btnSave.getAttribute("data-id");
        const row = btnSave.closest("tr");
        const newName = (row?.querySelector(".worker-edit-name")?.value || "").trim().slice(0, 20);
        const newJob = (row?.querySelector(".worker-edit-job")?.value || "").trim().slice(0, 20);
        if (!newName) {
          alert("성명을 입력해 주세요.");
          return;
        }
        const dup = (appState.workers || []).some((w) => w.id !== id && w.name === newName && (w.job || "") === newJob);
        if (dup) {
          alert(`이미 동일한 근로자(${newName}${newJob ? " / " + newJob : ""})가 등록되어 있습니다.`);
          return;
        }
        const target = (appState.workers || []).find((w) => w.id === id);
        if (target) {
          target.name = newName;
          target.job = newJob;
        }
        editingWorkerId = null;
        renderWorkersSettingsUI();
        renderGapjiRosterSelector(getCurrentSession());
        onSessionDataChanged();
        setStatus("근로자 정보가 수정되었습니다.");
      } else if (btnDel) {
        const id = btnDel.getAttribute("data-id");
        const target = (appState.workers || []).find((w) => w.id === id);
        if (!target) return;
        if (!confirm(`근로자 "${target.name}"을(를) 명단에서 삭제하시겠습니까?`)) return;
        appState.workers = appState.workers.filter((w) => w.id !== id);
        (appState.sessions || []).forEach((s) => {
          if (Array.isArray(s.attendeeIds)) {
            s.attendeeIds = s.attendeeIds.filter((aid) => aid !== id);
          }
        });
        if (editingWorkerId === id) editingWorkerId = null;
        renderWorkersSettingsUI();
        renderGapjiRosterSelector(getCurrentSession());
        onSessionDataChanged();
        setStatus(`근로자 삭제됨: ${target.name}`);
      }
    });
  }

  // 갑지 탭: 설정 탭으로 이동
  const btnGotoSettings = document.getElementById("btn-goto-settings-workers");
  if (btnGotoSettings) {
    btnGotoSettings.addEventListener("click", () => {
      const settingsNav = document.querySelector('.nav-item[data-tab="settings"]');
      if (settingsNav) settingsNav.click();
      setTimeout(() => {
        document.getElementById("settings-workers-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
        document.getElementById("worker-input-name")?.focus();
      }, 100);
    });
  }

  // 갑지 탭: 체크박스 변경 (이벤트 위임)
  const rosterListEl = document.getElementById("gapji-roster-list");
  if (rosterListEl) {
    rosterListEl.addEventListener("change", (e) => {
      if (!e.target.classList.contains("chk-gapji-attendee")) return;
      const s = getCurrentSession();
      const checkedIds = Array.from(rosterListEl.querySelectorAll(".chk-gapji-attendee:checked")).map((c) => c.value);
      s.attendeeIds = checkedIds;
      syncHeadcountFromRoster(s);
      onSessionDataChanged();
    });
  }

  const btnSelectAll = document.getElementById("btn-roster-select-all");
  if (btnSelectAll) {
    btnSelectAll.addEventListener("click", () => {
      const s = getCurrentSession();
      s.attendeeIds = (appState.workers || []).map((w) => w.id);
      renderGapjiRosterSelector(s);
      onSessionDataChanged();
    });
  }

  const btnClearAll = document.getElementById("btn-roster-clear-all");
  if (btnClearAll) {
    btnClearAll.addEventListener("click", () => {
      const s = getCurrentSession();
      s.attendeeIds = [];
      renderGapjiRosterSelector(s);
      onSessionDataChanged();
    });
  }

  const incRosterChk = document.getElementById("gapji-includeRoster");
  if (incRosterChk) {
    incRosterChk.addEventListener("change", (e) => {
      const s = getCurrentSession();
      s.includeRoster = e.target.checked;
      onSessionDataChanged();
    });
  }

  const extraBlankInput = document.getElementById("gapji-rosterExtraBlank");
  if (extraBlankInput) {
    extraBlankInput.addEventListener("input", (e) => {
      const s = getCurrentSession();
      let val = parseInt(e.target.value, 10);
      if (isNaN(val) || val < 0) val = 0;
      if (val > 30) val = 30;
      s.rosterExtraBlank = val;
      onSessionDataChanged();
    });
  }
}

function renderRosterSheets(session) {
  const container = document.getElementById("sheets-roster-container");
  if (!container) return 0;

  if (!session || session.includeRoster !== true) {
    container.innerHTML = "";
    container.style.display = "none";
    return 0;
  }

  const selectedSet = new Set(Array.isArray(session.attendeeIds) ? session.attendeeIds : []);
  const selectedWorkers = (appState.workers || []).filter((w) => selectedSet.has(w.id));
  const extraBlank = Math.max(0, Math.min(30, parseInt(session.rosterExtraBlank || 0, 10) || 0));
  const totalCount = selectedWorkers.length + extraBlank;

  if (totalCount === 0) {
    container.innerHTML = "";
    container.style.display = "none";
    return 0;
  }

  const ROWS_PER_PAGE = 25;
  const pageCount = Math.ceil(totalCount / ROWS_PER_PAGE);
  const siteName = session.siteName || appState.settings?.siteName || "";
  const place = session.place || appState.settings?.defaultPlace || "";
  const dateStr = formatDateKorean(session.date);
  const educator = session.educator || appState.settings?.educator || "";
  const timeText = session.timeText || "2시간(08:00~10:00)";
  const eduLabel = getEduTypeLabelText(session);

  let html = "";
  for (let p = 0; p < pageCount; p++) {
    let rowsHtml = "";
    for (let i = 0; i < ROWS_PER_PAGE; i++) {
      const idx = p * ROWS_PER_PAGE + i;
      const rowNo = idx + 1;
      if (idx < selectedWorkers.length) {
        const w = selectedWorkers[idx];
        rowsHtml += `<tr><td>${rowNo}</td><td>${escapeHtml(w.job || "")}</td><td>${escapeHtml(w.name)}</td><td></td></tr>`;
      } else {
        rowsHtml += `<tr><td>${rowNo}</td><td></td><td></td><td></td></tr>`;
      }
    }

    html += `
      <div class="a4-sheet sheet-roster" id="sheet-roster-${p}">
        <div>
          <div class="roster-sheet-title">안전보건교육 참석자 명단</div>
          <table class="roster-meta-table">
            <colgroup>
              <col style="width: 64pt;"><col><col style="width: 64pt;"><col>
            </colgroup>
            <tbody>
              <tr>
                <th>현 장 명</th><td>${escapeHtml(siteName)}</td>
                <th>교육종류</th><td>${escapeHtml(eduLabel)}</td>
              </tr>
              <tr>
                <th>교육일시</th><td>${escapeHtml(dateStr)}</td>
                <th>장 소</th><td>${escapeHtml(place)}</td>
              </tr>
              <tr>
                <th>교육시간</th><td colspan="3">${escapeHtml(timeText)}</td>
              </tr>
            </tbody>
          </table>
          <table class="roster-list-table">
            <colgroup>
              <col style="width: 36pt;"><col style="width: 110pt;"><col style="width: 110pt;"><col>
            </colgroup>
            <thead>
              <tr>
                <th>번호</th><th>직종</th><th>성명</th><th>서명(또는 인)</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </div>
        <div class="roster-sheet-footer">교육 실시자: ${escapeHtml(educator)} &nbsp;&nbsp;(서명)</div>
      </div>
    `;
  }

  container.style.display = "contents";
  container.innerHTML = html;
  return pageCount;
}

// ==========================================================================
// NW-43: 교육시간 법정 기준 점검 (별표 4)
// ==========================================================================
function parseEduMinutes(timeText) {
  if (typeof timeText !== "string" || !timeText.trim()) {
    return { minutes: null, mismatch: false, inputText: "" };
  }
  const raw = timeText.trim();

  // 1. 시각 범위 HH:MM~HH:MM
  let rangeMinutes = null;
  const rangeMatch = /(\d{1,2})\s*:\s*(\d{2})\s*[~\-～]\s*(\d{1,2})\s*:\s*(\d{2})/.exec(raw);
  if (rangeMatch) {
    const sh = parseInt(rangeMatch[1], 10);
    const sm = parseInt(rangeMatch[2], 10);
    const eh = parseInt(rangeMatch[3], 10);
    const em = parseInt(rangeMatch[4], 10);
    if (sh >= 0 && sh <= 23 && sm >= 0 && sm <= 59 && eh >= 0 && eh <= 23 && em >= 0 && em <= 59) {
      const startMin = sh * 60 + sm;
      const endMin = eh * 60 + em;
      if (endMin > startMin) {
        rangeMinutes = endMin - startMin;
      }
    }
  }

  // 2. N시간(M분) 또는 N분
  let textMinutes = null;
  const hourMatch = /(\d+(?:\.\d+)?)\s*시간(?:\s*(\d+)\s*분)?/.exec(raw);
  if (hourMatch) {
    const hVal = parseFloat(hourMatch[1]);
    const mVal = hourMatch[2] ? parseInt(hourMatch[2], 10) : 0;
    if (!isNaN(hVal) && hVal >= 0 && !isNaN(mVal) && mVal >= 0) {
      textMinutes = Math.round(hVal * 60) + mVal;
    }
  } else {
    const minMatch = /(\d+)\s*분/.exec(raw);
    if (minMatch) {
      const mVal = parseInt(minMatch[1], 10);
      if (!isNaN(mVal) && mVal >= 0) {
        textMinutes = mVal;
      }
    }
  }

  const minutes = (rangeMinutes !== null) ? rangeMinutes : textMinutes;
  const mismatch = (rangeMinutes !== null && textMinutes !== null && Math.abs(rangeMinutes - textMinutes) >= 1);

  let inputText = "";
  if (minutes !== null) {
    const hrs = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hrs > 0 && mins > 0) inputText = `${hrs}시간 ${mins}분`;
    else if (hrs > 0) inputText = `${hrs}시간`;
    else inputText = `${mins}분`;
  }

  return { minutes, mismatch, rangeMinutes, textMinutes, inputText };
}

function getEduPeriodMonths(period) {
  if (period === "매반기") return 6;
  if (period === "연간") return 12;
  return 12;
}

function formatEduMinutes(totalMinutes) {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}시간 ${m}분`;
  if (h > 0) return `${h}시간`;
  return `${m}분`;
}

function buildRecommendedTimeText(targetHours, period, baseTimeText) {
  const months = getEduPeriodMonths(period);
  const legalMinutes = Math.round(targetHours * 60);
  const monthlyMinutes = Math.ceil(legalMinutes / months);
  let startMin = 8 * 60;
  if (typeof baseTimeText === "string" && baseTimeText.trim()) {
    const m = /(\d{1,2})\s*:\s*(\d{2})/.exec(baseTimeText);
    if (m) {
      const sh = parseInt(m[1], 10);
      const sm = parseInt(m[2], 10);
      if (sh >= 0 && sh <= 23 && sm >= 0 && sm <= 59) {
        startMin = sh * 60 + sm;
      }
    }
  }
  const endMin = startMin + monthlyMinutes;
  if (endMin >= 24 * 60) {
    return { ok: false, error: "종료 시각이 24:00 이상이 되어 권장 시간을 적용할 수 없습니다." };
  }
  const shStr = String(Math.floor(startMin / 60)).padStart(2, "0");
  const smStr = String(startMin % 60).padStart(2, "0");
  const ehStr = String(Math.floor(endMin / 60)).padStart(2, "0");
  const emStr = String(endMin % 60).padStart(2, "0");
  return {
    ok: true,
    minutes: monthlyMinutes,
    text: `${formatEduMinutes(monthlyMinutes)}(${shStr}:${smStr}~${ehStr}:${emStr})`
  };
}

function parseStrictIsoDateLocal(dateStr) {
  if (typeof dateStr !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return null;
  const y = parseInt(m[1], 10);
  const mon = parseInt(m[2], 10);
  const d = parseInt(m[3], 10);
  const dt = new Date(y, mon - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mon - 1 || dt.getDate() !== d) return null;
  return { y, mon, d };
}

function addMonthsIsoLocal(dateStr, monthsToAdd) {
  const parsed = parseStrictIsoDateLocal(dateStr);
  if (!parsed) return { ok: false, date: "", monthNum: 0 };
  const totalMonths = (parsed.y * 12 + (parsed.mon - 1)) + monthsToAdd;
  const ty = Math.floor(totalMonths / 12);
  const tm = totalMonths % 12;
  const lastDay = new Date(ty, tm + 1, 0).getDate();
  const td = Math.min(parsed.d, lastDay);
  return {
    ok: true,
    date: `${ty}-${String(tm + 1).padStart(2, "0")}-${String(td).padStart(2, "0")}`,
    monthNum: tm + 1
  };
}

function computeCumulativeEduMinutes(session) {
  if (!eduHoursData || !session) return null;
  if (session.eduType !== "regular" && session.eduType !== "supervisor") return null;
  const baseDate = parseStrictIsoDateLocal(session.date);
  if (!baseDate) return null;

  const isRegular = session.eduType === "regular";
  const targetRc = isRegular
    ? (["other", "office", "sales"].includes(session.regularClass) ? session.regularClass : "other")
    : "";
  let targetHours = 0;
  if (isRegular) {
    const rg = eduHoursData.regular;
    if (!rg) return null;
    targetHours = Number(rg[targetRc] !== undefined ? rg[targetRc] : rg.other);
  } else {
    const sv = eduHoursData.supervisor;
    if (!sv) return null;
    targetHours = Number(sv.regular);
  }

  const baseHalf = baseDate.mon <= 6 ? 1 : 2;
  const periodLabel = isRegular
    ? `${baseDate.y}년 ${baseHalf === 1 ? "상반기" : "하반기"}`
    : `${baseDate.y}년`;

  const getSiteKey = (s) => ((s?.siteName || appState.settings?.siteName || "").replace(/\s+/g, ""));
  const targetSiteKey = getSiteKey(session);

  let totalMinutes = 0;
  let count = 0;
  let seenSelf = false;
  const sessions = Array.isArray(appState.sessions) ? appState.sessions : [];

  for (const item of sessions) {
    const s = (item && item.id === session.id) ? session : item;
    if (!s) continue;
    if (s.id === session.id) {
      seenSelf = true;
    } else {
      if (s.eduType !== session.eduType) continue;
      if (isRegular) {
        const rc = ["other", "office", "sales"].includes(s.regularClass) ? s.regularClass : "other";
        if (rc !== targetRc) continue;
      }
      if (getSiteKey(s) !== targetSiteKey) continue;
      const d = parseStrictIsoDateLocal(s.date);
      if (!d || d.y !== baseDate.y) continue;
      if (isRegular && (d.mon <= 6 ? 1 : 2) !== baseHalf) continue;
    }
    const p = parseEduMinutes(s.timeText || "");
    const mins = (p.minutes !== null && p.minutes > 0) ? p.minutes : 0;
    totalMinutes += mins;
    count += 1;
  }

  if (!seenSelf) {
    const p = parseEduMinutes(session.timeText || "");
    const mins = (p.minutes !== null && p.minutes > 0) ? p.minutes : 0;
    totalMinutes += mins;
    count += 1;
  }

  const skipCheck = session.skipEduHoursCheck === true;
  const legalMinutes = Math.round(targetHours * 60);
  const remainingMinutes = Math.max(0, legalMinutes - totalMinutes);
  const isMet = totalMinutes >= legalMinutes;
  const cumLine = skipCheck
    ? `${periodLabel} 누적: ${count}회 · ${formatEduMinutes(totalMinutes)} / 법정 ${targetHours}시간 (점검 꺼짐)`
    : `${periodLabel} 누적: ${count}회 · ${formatEduMinutes(totalMinutes)} / 법정 ${targetHours}시간 — ${isMet ? "충족 ✅" : `남은 ${formatEduMinutes(remainingMinutes)} ⚠️`}`;

  return {
    periodLabel,
    count,
    totalMinutes,
    legalMinutes,
    remainingMinutes,
    isMet,
    skipCheck,
    cumLine,
    cumNote: "(달력 기준 · 같은 현장·같은 교육종류 회차의 합계 · 전원 참석 가정)"
  };
}

function buildCumulativeEduPlan(targetHours, period, parsed, skipCheck = false) {
  const months = getEduPeriodMonths(period);
  const periodShort = months === 6 ? "반기" : "연";
  const legalMinutes = Math.round(targetHours * 60);
  const monthlyMinutes = Math.ceil(legalMinutes / months);
  let checkLine = "";
  let planStatus = "";

  if (parsed && parsed.minutes !== null && parsed.minutes > 0) {
    const totalInputMinutes = parsed.minutes * months;
    const isPlanMet = totalInputMinutes >= legalMinutes;
    const sumText = formatEduMinutes(totalInputMinutes);
    const neededText = formatEduMinutes(monthlyMinutes);
    if (skipCheck) {
      checkLine = `현재 입력 ${parsed.inputText} × 월 1회 → ${periodShort} 합계 ${sumText} / 법정 ${targetHours}시간 (점검 꺼짐)`;
      planStatus = "";
    } else {
      checkLine = `현재 입력 ${parsed.inputText} × 월 1회 → ${periodShort} 합계 ${sumText} ${isPlanMet ? "충족 ✅" : `부족 ⚠️ (월 ${neededText} 이상 필요)`}`;
      planStatus = isPlanMet ? "ok" : "warn";
    }
  }

  return {
    months,
    periodShort,
    monthlyText: formatEduMinutes(monthlyMinutes),
    checkLine,
    planStatus
  };
}

function evaluateEduHours(session) {
  if (!eduHoursData || !session) return null;

  const workerClass = ["daily", "short", "other"].includes(session.workerClass) ? session.workerClass : "daily";
  const regularClass = ["other", "office", "sales"].includes(session.regularClass) ? session.regularClass : "other";
  const shortTerm = session.shortTermWork === true;
  const skipCheck = session.skipEduHoursCheck === true;
  const parsed = parseEduMinutes(session.timeText || "");

  if (session.eduType === "regular") {
    const rg = eduHoursData.regular;
    if (!rg) return null;
    const regularLabels = {
      other: "그 밖의 근로자",
      office: "사무직",
      sales: "판매업무 직접 종사"
    };
    const targetHours = Number(rg[regularClass] !== undefined ? rg[regularClass] : rg.other);
    const plan = buildCumulativeEduPlan(targetHours, rg.period, parsed, skipCheck);
    const cumSummary = computeCumulativeEduMinutes(session);
    return {
      cumulative: true,
      skipCheck,
      showWorkerClass: false,
      showRegularClass: true,
      regularClass,
      targetHours,
      period: rg.period,
      showShortOption: false,
      showShortTerm: false,
      infoText: `법정 기준(별표 4): ${regularLabels[regularClass]} ${rg.period} ${targetHours}시간 이상 — 연 환산 ${targetHours * 2}시간 · 회차를 나눠 실시할 수 있으나 기간 합계로 충족해야 합니다.`,
      planLine: `월별 분배 안내: 월 1회 실시 시 월 ${plan.monthlyText} (${plan.periodShort} ${plan.months}회 = ${targetHours}시간)`,
      checkLine: plan.checkLine,
      planStatus: plan.planStatus,
      cumSummary,
      parsed,
      isShortage: false
    };
  }

  if (session.eduType === "supervisor") {
    const sv = eduHoursData.supervisor;
    if (!sv) return null;
    const targetHours = Number(sv.regular);
    const plan = buildCumulativeEduPlan(targetHours, sv.period, parsed, skipCheck);
    const cumSummary = computeCumulativeEduMinutes(session);
    return {
      cumulative: true,
      skipCheck,
      showWorkerClass: false,
      showRegularClass: false,
      targetHours,
      period: sv.period,
      showShortOption: false,
      showShortTerm: false,
      infoText: `법정 기준(별표 4): 관리감독자 정기교육 ${sv.period} ${targetHours}시간 이상 · 회차를 나눠 실시할 수 있으나 기간 합계로 충족해야 합니다.`,
      planLine: `월별 분배 안내: 월 평균 ${plan.monthlyText} (${plan.periodShort} ${plan.months}회 = ${targetHours}시간) · 분기 4시간 × 4회로도 가능`,
      checkLine: plan.checkLine,
      planStatus: plan.planStatus,
      cumSummary,
      parsed,
      isShortage: false
    };
  }

  let minHours = null;
  let targetLabel = "";
  let showWorkerClass = true;
  let showShortOption = false;
  let showShortTerm = false;

  if (session.eduType === "newhire") {
    const nh = eduHoursData.newhire;
    if (!nh) return null;
    showShortOption = true;
    if (workerClass === "short") {
      minHours = nh.short;
      targetLabel = "1주 초과~1개월 이하 기간제";
    } else if (workerClass === "other") {
      minHours = nh.other;
      targetLabel = "그 밖의 근로자";
    } else {
      minHours = nh.daily;
      targetLabel = "일용·1주 이하 기간제";
    }
  } else if (session.eduType === "workchange") {
    const wc = eduHoursData.workchange;
    if (!wc) return null;
    if (workerClass === "daily") {
      minHours = wc.daily;
      targetLabel = "일용·1주 이하 기간제";
    } else {
      minHours = wc.other;
      targetLabel = "그 밖의 근로자";
    }
  } else if (session.eduType === "contractor") {
    const ct = eduHoursData.contractor;
    if (!ct) return null;
    showWorkerClass = false;
    showShortTerm = true;
    minHours = shortTerm ? ct.firstShort : ct.first;
    targetLabel = shortTerm ? "특수형태·단기간·간헐적 작업" : "특수형태근로종사자";
  } else if (session.eduType === "special") {
    const sp = eduHoursData.special;
    const ct = eduHoursData.contractor;
    if (!sp) return null;
    showShortTerm = true;
    if (session.contractorSpecial === true && ct) {
      showWorkerClass = false;
      minHours = shortTerm ? ct.specialShort : ct.special;
      targetLabel = shortTerm ? "특수형태 특별·단기간·간헐적 작업" : "특수형태근로종사자 특별교육";
    } else {
      const works = Array.isArray(session.specialWorks) ? session.specialWorks : [];
      const hasCrane39 = works.some((sw) => sw === "w39" || String(sw) === "39");
      if (workerClass === "daily") {
        minHours = hasCrane39 ? sp.crane : sp.daily;
        targetLabel = hasCrane39 ? "일용·1주 이하(타워크레인 신호작업)" : "일용·1주 이하 기간제";
      } else {
        minHours = shortTerm ? sp.shortInterm : sp.other;
        targetLabel = shortTerm ? "그 밖의 근로자(단기간·간헐적)" : "그 밖의 근로자";
      }
    }
  } else {
    return null;
  }

  const isShortage = !skipCheck && (minHours !== null && parsed.minutes !== null && parsed.minutes < minHours * 60);
  return {
    cumulative: false,
    skipCheck,
    showWorkerClass,
    showShortOption,
    showShortTerm,
    minHours,
    targetLabel,
    parsed,
    inputText: parsed.inputText,
    isShortage
  };
}

function updateEduHoursHelperUI(session) {
  const helper = document.getElementById("edu-hours-helper");
  if (!helper) return;

  if (!eduHoursData || !session) {
    helper.style.display = "none";
    return;
  }

  const evalRes = evaluateEduHours(session);
  if (!evalRes) {
    helper.style.display = "none";
    return;
  }

  helper.style.display = "flex";
  const lblWc = document.getElementById("lbl-gapji-workerClass");
  const selWc = document.getElementById("gapji-workerClass");
  const lblRc = document.getElementById("lbl-gapji-regularClass");
  const selRc = document.getElementById("gapji-regularClass");
  const wrapSt = document.getElementById("wrap-shortTermWork");
  const chkSt = document.getElementById("gapji-shortTermWork");
  const chkSkip = document.getElementById("gapji-skipEduHoursCheck");
  const statusEl = document.getElementById("edu-hours-status");
  const planEl = document.getElementById("edu-hours-plan");
  const planActionsEl = document.getElementById("edu-hours-plan-actions");

  if (lblWc) lblWc.style.display = evalRes.showWorkerClass ? "inline-block" : "none";
  if (selWc) {
    selWc.style.display = evalRes.showWorkerClass ? "inline-block" : "none";
    const shortOpt = selWc.querySelector('option[value="short"]');
    if (shortOpt) {
      shortOpt.hidden = !evalRes.showShortOption;
      shortOpt.disabled = !evalRes.showShortOption;
    }
    let val = ["daily", "short", "other"].includes(session.workerClass) ? session.workerClass : "daily";
    if (!evalRes.showShortOption && val === "short") val = "other";
    selWc.value = val;
  }
  const showRc = evalRes.showRegularClass === true;
  if (lblRc) lblRc.style.display = showRc ? "inline-block" : "none";
  if (selRc) {
    selRc.style.display = showRc ? "inline-block" : "none";
    selRc.value = ["other", "office", "sales"].includes(session.regularClass) ? session.regularClass : "other";
  }
  if (wrapSt) wrapSt.style.display = evalRes.showShortTerm ? "inline-flex" : "none";
  if (chkSt) chkSt.checked = (session.shortTermWork === true);
  if (chkSkip) chkSkip.checked = (session.skipEduHoursCheck === true);

  if (statusEl) {
    statusEl.className = "edu-hours-status";
    if (evalRes.cumulative) {
      statusEl.textContent = `ℹ️ ${evalRes.infoText}`;
    } else if (evalRes.skipCheck) {
      statusEl.textContent = `ℹ️ 교육시간 점검 꺼짐 (참고: 법정 최소 ${evalRes.minHours}시간 · 별표 4 · ${evalRes.targetLabel})`;
    } else {
      let msg = `법정 최소 교육시간: ${evalRes.minHours}시간 (별표 4 · ${evalRes.targetLabel})`;
      if (evalRes.parsed.minutes !== null) {
        if (evalRes.isShortage) {
          msg += ` / 입력: ${evalRes.inputText} → ⚠️ 미달`;
          statusEl.classList.add("is-warn");
        } else {
          msg += ` / 입력: ${evalRes.inputText} → ✅ 충족`;
          statusEl.classList.add("is-ok");
        }
      }
      if (evalRes.parsed.mismatch) {
        const textHrs = Math.round((evalRes.parsed.textMinutes / 60) * 10) / 10;
        msg += ` (표기 ${textHrs}시간과 시각 범위가 다릅니다)`;
      }
      statusEl.textContent = msg;
    }
  }

  if (planEl) {
    planEl.textContent = "";
    planEl.className = "edu-hours-plan no-print";
    if (evalRes.cumulative && evalRes.planLine) {
      if (evalRes.planStatus === "ok") planEl.classList.add("is-ok");
      else if (evalRes.planStatus === "warn") planEl.classList.add("is-warn");

      const lineDiv = document.createElement("div");
      lineDiv.className = "edu-hours-plan-line";
      lineDiv.textContent = evalRes.planLine;
      planEl.appendChild(lineDiv);

      if (evalRes.checkLine) {
        const checkDiv = document.createElement("div");
        checkDiv.className = "edu-hours-plan-check";
        checkDiv.textContent = evalRes.checkLine;
        planEl.appendChild(checkDiv);
      }
      if (evalRes.cumSummary) {
        const cumDiv = document.createElement("div");
        const cumClass = evalRes.cumSummary.skipCheck
          ? "edu-hours-plan-cum"
          : `edu-hours-plan-cum ${evalRes.cumSummary.isMet ? "is-ok" : "is-warn"}`;
        cumDiv.className = cumClass;
        cumDiv.textContent = evalRes.cumSummary.cumLine;
        planEl.appendChild(cumDiv);

        const noteDiv = document.createElement("div");
        noteDiv.className = "edu-hours-plan-note";
        noteDiv.textContent = evalRes.cumSummary.cumNote;
        planEl.appendChild(noteDiv);
      }
      planEl.style.display = "flex";
      if (planActionsEl) planActionsEl.style.display = "flex";
    } else {
      planEl.style.display = "none";
      if (planActionsEl) planActionsEl.style.display = "none";
    }
  }
}

function getSessionDuplicateKey(s) {
  const d = (s?.date || "").trim();
  const et = s?.eduType || "newhire";
  if (et === "regular") {
    const rc = ["other", "office", "sales"].includes(s?.regularClass) ? s.regularClass : "other";
    return `${d}::regular::${rc}`;
  }
  return `${d}::${et}`;
}

function updateMonthlyCloneModalPreview() {
  const modal = document.getElementById("modal-monthly-clone");
  if (!modal) return;
  const countIn = document.getElementById("monthly-clone-count");
  const errEl = document.getElementById("monthly-clone-error");
  const prevEl = document.getElementById("monthly-clone-preview");
  const confirmBtn = document.getElementById("btn-monthly-clone-confirm");
  const curr = getCurrentSession();

  const parsedDate = parseStrictIsoDateLocal(curr?.date);
  if (!parsedDate) {
    if (errEl) {
      errEl.textContent = "현재 회차의 교육 일자(YYYY-MM-DD)가 올바르지 않아 월별 반복 복제를 할 수 없습니다.";
      errEl.style.display = "block";
    }
    if (prevEl) prevEl.textContent = "";
    if (confirmBtn) confirmBtn.disabled = true;
    return;
  }

  let count = parseInt(countIn?.value || "0", 10);
  if (isNaN(count) || count < 1 || count > 12) {
    if (errEl) {
      errEl.textContent = "반복 횟수는 1~12 사이의 정수여야 합니다.";
      errEl.style.display = "block";
    }
    if (prevEl) prevEl.textContent = "";
    if (confirmBtn) confirmBtn.disabled = true;
    return;
  }

  if (errEl) errEl.style.display = "none";
  if (confirmBtn) confirmBtn.disabled = false;

  const existingKeys = new Set((appState.sessions || []).map(getSessionDuplicateKey));
  const lines = [];
  for (let i = 1; i <= count; i++) {
    const shifted = addMonthsIsoLocal(curr.date, i);
    if (!shifted.ok) continue;
    const key = getSessionDuplicateKey({ ...curr, date: shifted.date });
    const isDup = existingKeys.has(key);
    lines.push(`${i}. ${shifted.date}${isDup ? " (이미 있어 건너뜀)" : ""}`);
    existingKeys.add(key);
  }
  if (prevEl) prevEl.textContent = lines.join("\n");
}

function closeMonthlyCloneModal(restoreFocus = true) {
  const modal = document.getElementById("modal-monthly-clone");
  if (!modal) return;
  modal.style.display = "none";
  if (restoreFocus) {
    const btnMenu = document.getElementById("btn-clone-menu");
    if (btnMenu) btnMenu.focus();
  }
}

function openMonthlyCloneModal() {
  const modal = document.getElementById("modal-monthly-clone");
  if (!modal) return;
  const curr = getCurrentSession();
  const countIn = document.getElementById("monthly-clone-count");
  const applyWrap = document.getElementById("monthly-clone-apply-rec-wrap");
  const applyChk = document.getElementById("monthly-clone-apply-rec");

  const isCum = curr?.eduType === "regular" || curr?.eduType === "supervisor";
  if (countIn) {
    countIn.value = curr?.eduType === "supervisor" ? "11" : "5";
  }
  if (applyWrap) applyWrap.style.display = isCum ? "flex" : "none";
  if (applyChk) applyChk.checked = isCum;

  updateMonthlyCloneModalPreview();
  modal.style.display = "flex";
  if (countIn) countIn.focus();
}

function executeMonthlyClone() {
  const curr = getCurrentSession();
  const parsedDate = parseStrictIsoDateLocal(curr?.date);
  if (!parsedDate) return;

  const countIn = document.getElementById("monthly-clone-count");
  const count = parseInt(countIn?.value || "0", 10);
  if (isNaN(count) || count < 1 || count > 12) return;

  const applyChk = document.getElementById("monthly-clone-apply-rec");
  const isCum = curr.eduType === "regular" || curr.eduType === "supervisor";
  const evalRes = isCum ? evaluateEduHours(curr) : null;
  const shouldApplyRec = Boolean(isCum && applyChk && applyChk.checked && evalRes && evalRes.cumulative);
  const recRes = shouldApplyRec ? buildRecommendedTimeText(evalRes.targetHours, evalRes.period, curr.timeText) : null;

  const existingKeys = new Set((appState.sessions || []).map(getSessionDuplicateKey));
  const baseTs = Date.now();
  const rand = Math.random().toString(36).slice(2, 6);
  let createdCount = 0;
  let skippedCount = 0;
  let firstCreatedId = null;

  for (let i = 1; i <= count; i++) {
    const shifted = addMonthsIsoLocal(curr.date, i);
    if (!shifted.ok) {
      skippedCount += 1;
      continue;
    }
    const dupKey = getSessionDuplicateKey({ ...curr, date: shifted.date });
    if (existingKeys.has(dupKey)) {
      skippedCount += 1;
      continue;
    }
    existingKeys.add(dupKey);

    const cloned = JSON.parse(JSON.stringify(curr));
    cloned.id = `session_${baseTs}_${rand}_${i}`;
    cloned.date = shifted.date;
    if (curr.name && typeof curr.name === "string" && curr.name.trim()) {
      cloned.name = `${curr.name.trim()} ${shifted.monthNum}월`.slice(0, 60);
    } else {
      cloned.name = "";
    }
    if (recRes && recRes.ok) {
      cloned.timeText = recRes.text;
    }

    appState.sessions.push(cloned);
    if (!firstCreatedId) firstCreatedId = cloned.id;
    createdCount += 1;
  }

  closeMonthlyCloneModal(false);
  if (createdCount > 0 && firstCreatedId) {
    appState.currentSessionId = firstCreatedId;
    updateSessionSelectOptions();
    applyCurrentSessionToForm();
    onSessionDataChanged();
  }
  setStatus(`월별 반복 복제 완료: ${createdCount}개 생성 (건너뜀 ${skippedCount}개)`, createdCount === 0);
}

function initEduHoursEvents() {
  const selWc = document.getElementById("gapji-workerClass");
  if (selWc) {
    selWc.addEventListener("change", (e) => {
      const s = getCurrentSession();
      s.workerClass = e.target.value;
      onSessionDataChanged();
    });
  }

  const selRc = document.getElementById("gapji-regularClass");
  if (selRc) {
    selRc.addEventListener("change", (e) => {
      const s = getCurrentSession();
      s.regularClass = e.target.value;
      onSessionDataChanged();
    });
  }

  const chkSt = document.getElementById("gapji-shortTermWork");
  if (chkSt) {
    chkSt.addEventListener("change", (e) => {
      const s = getCurrentSession();
      s.shortTermWork = e.target.checked;
      onSessionDataChanged();
    });
  }

  const chkSkip = document.getElementById("gapji-skipEduHoursCheck");
  if (chkSkip) {
    chkSkip.addEventListener("change", (e) => {
      const s = getCurrentSession();
      s.skipEduHoursCheck = e.target.checked;
      updateSessionSelectOptions();
      onSessionDataChanged();
    });
  }

  const btnApplyRec = document.getElementById("btn-apply-recommended-time");
  if (btnApplyRec) {
    btnApplyRec.addEventListener("click", () => {
      const s = getCurrentSession();
      const evalRes = evaluateEduHours(s);
      if (!evalRes || !evalRes.cumulative) return;
      const timeEl = document.getElementById("gapji-timeText");
      const baseTime = timeEl ? timeEl.value : s.timeText;
      const rec = buildRecommendedTimeText(evalRes.targetHours, evalRes.period, baseTime);
      if (!rec.ok) {
        setStatus(rec.error, true);
        return;
      }
      s.timeText = rec.text;
      if (timeEl) timeEl.value = rec.text;
      onSessionDataChanged();
      setStatus(`월 권장 시간(${rec.text})이 적용되었습니다.`);
    });
  }

  const mcCount = document.getElementById("monthly-clone-count");
  if (mcCount) {
    mcCount.addEventListener("input", updateMonthlyCloneModalPreview);
  }
  const mcClose = document.getElementById("btn-monthly-clone-close");
  const mcCancel = document.getElementById("btn-monthly-clone-cancel");
  const mcConfirm = document.getElementById("btn-monthly-clone-confirm");
  const mcModal = document.getElementById("modal-monthly-clone");
  if (mcClose) mcClose.addEventListener("click", () => closeMonthlyCloneModal(true));
  if (mcCancel) mcCancel.addEventListener("click", () => closeMonthlyCloneModal(true));
  if (mcConfirm) mcConfirm.addEventListener("click", executeMonthlyClone);
  if (mcModal) {
    mcModal.addEventListener("click", (e) => {
      if (e.target === mcModal) closeMonthlyCloneModal(true);
    });
    mcModal.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMonthlyCloneModal(true);
      }
    });
  }
}

// ==========================================================================
// NW-45: MSDS 공종별 프리셋 칩 & 3줄 가드
// ==========================================================================
const MSDS_LINE_CHAR_THRESHOLD = 58; // 기본 22종(125자) ≈ 3줄 기준 폴백 임계

function parseMsdsItemsList(text) {
  if (typeof text !== "string" || !text.trim()) return [];
  const rawParts = [];
  let buf = "";
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(" || ch === "（") {
      depth++;
      buf += ch;
    } else if ((ch === ")" || ch === "）") && depth > 0) {
      depth--;
      buf += ch;
    } else if ((ch === "," || ch === "\n") && depth === 0) {
      const trimmed = buf.trim();
      if (trimmed) rawParts.push(trimmed);
      buf = "";
    } else {
      buf += ch;
    }
  }
  const last = buf.trim();
  if (last) rawParts.push(last);

  const seen = new Set();
  const out = [];
  for (const p of rawParts) {
    if (!seen.has(p)) {
      seen.add(p);
      out.push(p);
    }
  }
  return out;
}

function normalizeMsdsUserPresets(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const p of rawList) {
    if (!p || typeof p !== "object") continue;
    const id = typeof p.id === "string" ? p.id.trim() : "";
    const label = typeof p.label === "string" ? p.label.trim().slice(0, 12) : "";
    if (!id || !label || !Array.isArray(p.items)) continue;
    const seen = new Set();
    const items = [];
    for (const it of p.items) {
      if (typeof it !== "string") continue;
      const t = it.trim();
      if (!t || seen.has(t)) continue;
      seen.add(t);
      items.push(t);
    }
    if (items.length === 0 || items.join(", ").length > 1000) continue;
    out.push({ id, label, items });
    if (out.length >= 20) break;
  }
  return out;
}

function getAllMsdsPresetGroups() {
  const bundle = (msdsPresetsData && Array.isArray(msdsPresetsData.groups))
    ? msdsPresetsData.groups.map((g) => ({ ...g, isUser: false }))
    : [];
  const user = (Array.isArray(appState.msdsUserPresets) ? appState.msdsUserPresets : [])
    .map((u) => ({ ...u, isUser: true }));
  return [...bundle, ...user];
}

function renderMsdsPresetChips() {
  const bar = document.getElementById("msds-preset-bar");
  const chipsWrap = document.getElementById("msds-preset-chips");
  if (!bar || !chipsWrap) return;

  const groups = getAllMsdsPresetGroups();
  if (groups.length === 0) {
    bar.style.display = "none";
    chipsWrap.innerHTML = "";
    return;
  }

  bar.style.display = "block";
  chipsWrap.innerHTML = groups.map((g) => {
    if (g.isUser) {
      return `<span class="msds-preset-chip-wrap is-user"><button type="button" class="msds-preset-chip is-user" data-group-id="${escapeHtml(g.id)}" aria-pressed="false">★ ${escapeHtml(g.label)}</button><button type="button" class="msds-preset-del" data-del-group-id="${escapeHtml(g.id)}" title="사용자 프리셋 삭제" aria-label="${escapeHtml(g.label)} 프리셋 삭제">×</button></span>`;
    }
    return `<button type="button" class="msds-preset-chip" data-group-id="${escapeHtml(g.id)}" aria-pressed="false">${escapeHtml(g.label)}</button>`;
  }).join("");
  syncMsdsPresetChipsFromTextarea();
}

function syncMsdsPresetChipsFromTextarea() {
  const chipsWrap = document.getElementById("msds-preset-chips");
  const textarea = document.getElementById("gapji-msdsExtra");
  if (!chipsWrap || !textarea) return;
  const groups = getAllMsdsPresetGroups();
  const currentSet = new Set(parseMsdsItemsList(textarea.value));

  chipsWrap.querySelectorAll(".msds-preset-chip").forEach((btn) => {
    const gid = btn.getAttribute("data-group-id");
    const grp = groups.find((g) => g.id === gid);
    const active = Boolean(grp && Array.isArray(grp.items) && grp.items.length > 0 && grp.items.every((it) => currentSet.has(it)));
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
  });
}

function measureMsdsRenderedLines() {
  const textarea = document.getElementById("gapji-msdsExtra");
  const rawText = textarea ? textarea.value.trim() : "";
  if (!rawText) return 0;

  const msdsSheet = document.getElementById("sheet-msds");
  const el = msdsSheet ? msdsSheet.querySelector(".extra-section-content") : null;
  if (el && msdsSheet.style.display !== "none" && el.offsetHeight > 0) {
    const cs = window.getComputedStyle(el);
    const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) * 1.4) || 14;
    return Math.max(1, Math.round(el.scrollHeight / lh));
  }
  return Math.max(1, Math.ceil(rawText.length / MSDS_LINE_CHAR_THRESHOLD));
}

function updateMsdsLineGuard() {
  const guardEl = document.getElementById("msds-line-guard");
  if (!guardEl) return;
  const lines = measureMsdsRenderedLines();
  if (lines > 3) {
    guardEl.className = "msds-line-guard no-print is-warn";
    guardEl.textContent = `예상 ${lines}줄 / 최대 3줄 — 3줄을 넘으면 칸이 빡빡해질 수 있어요`;
  } else {
    guardEl.className = "msds-line-guard no-print";
    guardEl.textContent = `예상 ${lines}줄 / 최대 3줄`;
  }
}

function initMsdsPresetsEvents() {
  const chipsWrap = document.getElementById("msds-preset-chips");
  if (!chipsWrap) return;

  chipsWrap.addEventListener("click", (e) => {
    const delBtn = e.target.closest(".msds-preset-del");
    if (delBtn) {
      const delId = delBtn.getAttribute("data-del-group-id");
      const list = Array.isArray(appState.msdsUserPresets) ? appState.msdsUserPresets : [];
      const target = list.find((u) => u.id === delId);
      if (!target) return;
      if (!confirm(`"★ ${target.label}" 사용자 프리셋을 삭제할까요?`)) return;
      appState.msdsUserPresets = list.filter((u) => u.id !== delId);
      renderMsdsPresetChips();
      onSessionDataChanged();
      setStatus(`"${target.label}" 사용자 프리셋이 삭제되었습니다.`);
      return;
    }

    const btn = e.target.closest(".msds-preset-chip");
    if (!btn) return;
    const groups = getAllMsdsPresetGroups();
    const gid = btn.getAttribute("data-group-id");
    const grp = groups.find((g) => g.id === gid);
    if (!grp || !Array.isArray(grp.items)) return;

    const textarea = document.getElementById("gapji-msdsExtra");
    if (!textarea) return;
    const s = getCurrentSession();
    let currentItems = parseMsdsItemsList(textarea.value);
    const isActive = btn.classList.contains("is-active");
    let truncated = false;

    if (!isActive) {
      // 추가 (중복 제외, 1000자 제한 준수)
      const currentSet = new Set(currentItems);
      for (const it of grp.items) {
        if (currentSet.has(it)) continue;
        const candidate = [...currentItems, it].join(", ");
        if (candidate.length > 1000) {
          truncated = true;
          break;
        }
        currentItems.push(it);
        currentSet.add(it);
      }
    } else {
      // 제거 (다른 켜진 칩이 포함하는 항목은 유지, 직접 입력분 보존)
      const otherActiveItems = new Set();
      chipsWrap.querySelectorAll(".msds-preset-chip.is-active").forEach((otherBtn) => {
        const ogid = otherBtn.getAttribute("data-group-id");
        if (ogid === gid) return;
        const ogrp = groups.find((g) => g.id === ogid);
        if (ogrp && Array.isArray(ogrp.items)) {
          ogrp.items.forEach((it) => otherActiveItems.add(it));
        }
      });
      const removeSet = new Set(grp.items.filter((it) => !otherActiveItems.has(it)));
      currentItems = currentItems.filter((it) => !removeSet.has(it));
    }

    const joined = currentItems.join(", ");
    textarea.value = joined;
    s.msdsExtra = joined;
    syncMsdsPresetChipsFromTextarea();
    onSessionDataChanged();
    if (truncated) {
      setStatus("1000자 제한으로 일부 물질을 추가하지 않았습니다.", true);
    }
  });

  const btnOpenSave = document.getElementById("btn-open-save-msds-preset");
  const formWrap = document.getElementById("msds-user-preset-form");
  const nameIn = document.getElementById("input-msds-preset-name");
  const btnSave = document.getElementById("btn-save-msds-preset");
  const btnCancel = document.getElementById("btn-cancel-msds-preset");
  if (btnOpenSave && formWrap && nameIn) {
    btnOpenSave.addEventListener("click", () => {
      formWrap.style.display = "inline-flex";
      nameIn.value = "";
      nameIn.focus();
    });
  }
  if (btnCancel && formWrap && nameIn) {
    btnCancel.addEventListener("click", () => {
      formWrap.style.display = "none";
      nameIn.value = "";
    });
  }
  if (btnSave && formWrap && nameIn) {
    btnSave.addEventListener("click", () => {
      const textarea = document.getElementById("gapji-msdsExtra");
      const items = parseMsdsItemsList(textarea ? textarea.value : "");
      if (items.length === 0) {
        setStatus("저장할 물질이 없습니다. 먼저 물질을 입력하세요.", true);
        return;
      }
      if (items.join(", ").length > 1000) {
        setStatus("물질 목록이 1000자를 초과하여 프리셋으로 저장할 수 없습니다.", true);
        return;
      }
      const label = nameIn.value.trim().slice(0, 12);
      if (!label) {
        setStatus("프리셋 이름을 입력하세요.", true);
        nameIn.focus();
        return;
      }
      if (!Array.isArray(appState.msdsUserPresets)) appState.msdsUserPresets = [];
      const existingIdx = appState.msdsUserPresets.findIndex((u) => u.label === label);
      if (existingIdx !== -1) {
        if (!confirm(`"${label}" 프리셋이 이미 있습니다. 덮어쓸까요?`)) return;
        appState.msdsUserPresets[existingIdx] = { ...appState.msdsUserPresets[existingIdx], label, items };
      } else {
        if (appState.msdsUserPresets.length >= 20) {
          setStatus("사용자 프리셋은 최대 20개까지 저장할 수 있습니다.", true);
          return;
        }
        appState.msdsUserPresets.push({
          id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          label,
          items
        });
      }
      formWrap.style.display = "none";
      nameIn.value = "";
      renderMsdsPresetChips();
      onSessionDataChanged();
      setStatus(`★ ${label} 프리셋이 저장되었습니다.`);
    });
  }
}

// ==========================================================================
// NW-49: 갑지 작성 탭 카드 접기/펴기 & 한 줄 요약
// ==========================================================================
function normalizeGapjiCollapsedSettings() {
  if (!appState.settings || typeof appState.settings !== "object") {
    appState.settings = {};
  }
  const raw = appState.settings.gapjiCollapsed;
  const def = { c1: false, c2: false, c3: false, c4: false };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    appState.settings.gapjiCollapsed = def;
    return;
  }
  appState.settings.gapjiCollapsed = {
    c1: raw.c1 === true,
    c2: raw.c2 === true,
    c3: raw.c3 === true,
    c4: raw.c4 === true
  };
}

function applyGapjiCollapsedState() {
  normalizeGapjiCollapsedSettings();
  const stateMap = appState.settings.gapjiCollapsed;
  document.querySelectorAll("#gapji-form .card-collapsible").forEach((card) => {
    const key = card.getAttribute("data-card-key");
    if (!key) return;
    const isCol = stateMap[key] === true;
    card.classList.toggle("is-collapsed", isCol);
    const title = card.querySelector(".card-title");
    if (title) title.setAttribute("aria-expanded", isCol ? "false" : "true");
    const arrow = card.querySelector(".card-collapse-arrow");
    if (arrow) arrow.textContent = isCol ? "▸" : "▾";
  });
}

let collapseSaveTimer = null;
function scheduleGapjiCollapseSave() {
  clearTimeout(collapseSaveTimer);
  collapseSaveTimer = setTimeout(async () => {
    try {
      await tauriInvoke("save_state", { json: JSON.stringify(appState, null, 2) });
    } catch (err) {
      console.warn("[NW-49] 접기 상태 저장 경고:", err);
    }
  }, 200);
}

function setGapjiCardCollapsed(key, collapsed) {
  normalizeGapjiCollapsedSettings();
  if (!(key in appState.settings.gapjiCollapsed)) return;
  appState.settings.gapjiCollapsed[key] = Boolean(collapsed);
  applyGapjiCollapsedState();
  scheduleGapjiCollapseSave();
}

function updateGapjiCardSummaries(session) {
  const s = session || getCurrentSession();
  if (!s) return;

  const s1 = document.getElementById("card-summary-c1");
  if (s1) {
    const label = getEduTypeLabelText(s);
    s1.textContent = (s.includeMsds !== false) ? `${label} · MSDS 동반` : label;
  }

  const s2 = document.getElementById("card-summary-c2");
  if (s2) {
    const parts = [];
    if (s.date) parts.push(s.date);
    if (s.headcount) parts.push(`${s.headcount}명`);
    if (s.timeText) parts.push(s.timeText);
    s2.textContent = parts.join(" · ");
  }

  const s3 = document.getElementById("card-summary-c3");
  if (s3) {
    let legalTxt = "";
    if (s.eduType === "special") {
      const cnt = Array.isArray(s.specialWorks) ? s.specialWorks.length : 0;
      legalTxt = `특별교육 ${cnt}종`;
    } else if (s.eduType === "contractor") {
      legalTxt = `법정 ${(legalTexts.contractor?.items || []).length || 14}항목`;
    } else if (s.eduType === "regular") {
      legalTxt = `법정 ${(legalTexts.regular?.items || []).length || 8}항목`;
    } else if (s.eduType === "supervisor") {
      legalTxt = `법정 ${(legalTexts.supervisor?.items || []).length || 13}항목`;
    } else {
      legalTxt = `법정 ${(legalTexts.newhire?.items || []).length || 11}항목`;
    }
    const extraVal = (s.eduType === "newhire" || s.eduType === "workchange")
      ? ((typeof s.extraNote === "string") ? s.extraNote : (legalTexts.newhire?.defaultExtra || ""))
      : (typeof s.extraNote === "string" ? s.extraNote : "");
    const hasExtraOut = (s.showExtra !== false) && Boolean(extraVal.trim());
    s3.textContent = hasExtraOut ? `${legalTxt} · 기타 현장 추가 출력` : `${legalTxt} · 기타 미출력`;
  }

  const s4 = document.getElementById("card-summary-c4");
  if (s4) {
    const photoCount = Array.isArray(s.photos) ? s.photos.filter(Boolean).length : 0;
    s4.textContent = `사진 ${photoCount}장`;
  }
}

function initGapjiCollapsibleCards() {
  document.querySelectorAll("#gapji-form .card-collapsible").forEach((card) => {
    const key = card.getAttribute("data-card-key");
    const title = card.querySelector(".card-title");
    if (!key || !title) return;

    const toggle = () => {
      normalizeGapjiCollapsedSettings();
      const next = !appState.settings.gapjiCollapsed[key];
      setGapjiCardCollapsed(key, next);
    };

    title.addEventListener("click", toggle);
    title.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle();
      }
    });
  });

  const btnAllCollapse = document.getElementById("btn-gapji-collapse-all");
  if (btnAllCollapse) {
    btnAllCollapse.addEventListener("click", () => {
      normalizeGapjiCollapsedSettings();
      appState.settings.gapjiCollapsed = { c1: true, c2: true, c3: true, c4: true };
      applyGapjiCollapsedState();
      scheduleGapjiCollapseSave();
    });
  }

  const btnAllExpand = document.getElementById("btn-gapji-expand-all");
  if (btnAllExpand) {
    btnAllExpand.addEventListener("click", () => {
      normalizeGapjiCollapsedSettings();
      appState.settings.gapjiCollapsed = { c1: false, c2: false, c3: false, c4: false };
      applyGapjiCollapsedState();
      scheduleGapjiCollapseSave();
    });
  }
}
