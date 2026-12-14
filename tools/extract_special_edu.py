# -*- coding: utf-8 -*-
"""
tools/extract_special_edu.py
위험작업 특별안전보건교육 40종 엑셀 추출 스크립트 (NW-4)
사용법: python tools/extract_special_edu.py "<엑셀 경로>" "<출력 JSON 경로>"
주의: 원본 엑셀 파일은 읽기 전용(read_only=True)으로 절대 수정/저장하지 않습니다.
"""

import sys
import os
import re
import json
import openpyxl

# 기본 경로
DEFAULT_EXCEL_PATH = r"<원본_엑셀_경로> 40종 모음.xlsx"
DEFAULT_OUTPUT_PATH = r"src/data/special_edu.json"

# 직무 참고표의 산안법 대상 작업번호 25종 우선순위 (순서 유지)
PRIORITY_JOB_NOS = [
    36, 2, 3, 12, 13, 14, 15, 17, 18, 19,
    20, 21, 22, 25, 26, 27, 28, 29, 30, 32,
    34, 35, 38, 39, 40
]

# 라벨 매핑 (오타 교정 및 중복 복사 라벨 대체 등 사용자 확인 단일 관리 위치)
LABEL_OVERRIDES = {
    # 20번: 엑셀 원본 "흑막이" 오타를 "흙막이"로 보정 (사용자 확인 2026-11-05)
    20: "흙막이 지보공 설치,해체",
    # 21번: B5에 22번 라벨이 복사되어 있으므로 시트명 기준 라벨 부여 (사용자 확인 2026-11-05)
    21: "터널 안에서의 굴착작업",
}

def parse_items(text):
    """
    텍스트를 항목 리스트로 분리:
    - 'ㅇ'로 시작하는 줄이 한 항목의 시작
    - 앞 공백이나 들여쓰기로 이어진 줄은 이전 항목에 이어 붙임
    - 불필요한 공백 제거, 글자 변경·맞춤법 교정 금지
    """
    if not text:
        return []
    lines = text.replace('\r\n', '\n').split('\n')
    items = []
    current_item = None

    for line in lines:
        stripped = line.strip()
        if not stripped:
            continue
        # 헤더 건너뛰기 (<공통 ... >)
        if stripped.startswith('<') and stripped.endswith('>'):
            continue
        if stripped.startswith('ㅇ'):
            if current_item is not None:
                items.append(current_item.strip())
            current_item = stripped
        else:
            if current_item is not None:
                current_item = current_item.rstrip() + ' ' + stripped
            else:
                current_item = stripped

    if current_item is not None:
        items.append(current_item.strip())

    return items

def parse_etc(text):
    """기타 교육내용 파싱 (ㅇ로 시작하는 교육 항목 위주)"""
    if not text:
        return []
    lines = text.replace('\r\n', '\n').split('\n')
    items = []
    current_item = None

    for line in lines:
        stripped = line.strip()
        if not stripped:
            continue
        if stripped.startswith('ㅇ'):
            if current_item is not None:
                items.append(current_item.strip())
            current_item = stripped
        elif current_item is not None:
            current_item = current_item.rstrip() + ' ' + stripped

    if current_item is not None:
        items.append(current_item.strip())

    return items

def extract(excel_path, output_path):
    if not os.path.exists(excel_path):
        raise FileNotFoundError(f"엑셀 파일을 찾을 수 없습니다: {excel_path}")

    # 원본 파일 수정시간 보존을 위한 검증용 mtime 기록
    initial_mtime = os.path.getmtime(excel_path)

    # read_only=True, data_only=True 로 원본 훼손 없이 안전하게 로드
    wb = openpyxl.load_workbook(excel_path, read_only=True, data_only=True)

    works = []
    common_block = None

    # 시트명 매핑 (시트 번호 순서대로)
    sheet_map = {}
    for name in wb.sheetnames:
        m = re.match(r'^(\d+)\.(.*)', name)
        if m:
            sheet_map[int(m.group(1))] = name

    for no in range(1, 41):
        if no not in sheet_map:
            raise ValueError(f"시트 번호 {no}번을 찾을 수 없습니다.")

        sname = sheet_map[no]
        ws = wb[sname]

        # 라벨 행("법적 교육내용") 및 본문 행 탐색 (20번 시트는 A10, 나머지는 A9 등 동적 감지)
        body_row = None
        for r in range(7, 13):
            val = ws.cell(r, 1).value
            if val and '법적' in str(val) and '교육내용' in str(val):
                body_row = r + 1
                break

        if not body_row:
            body_row = 10 if no == 20 else 9

        raw_body = ws.cell(body_row, 1).value or ""
        raw_etc = ws.cell(body_row, 5).value or ""

        # B5 작업명 또는 LABEL_OVERRIDES 적용
        b5_val = ws.cell(5, 2).value
        if no in LABEL_OVERRIDES:
            label = LABEL_OVERRIDES[no]
        elif b5_val and str(b5_val).strip():
            label = str(b5_val).strip()
        else:
            label = sname.split('.', 1)[1].strip()

        # 공통 블록 분리 (<공통 법적 교육내용>)
        parts = re.split(r'\s*<공통[^>]*>\s*', raw_body)
        work_raw = parts[0]
        common_raw = parts[1] if len(parts) > 1 else ""

        # 공통 블록 10개 항목 추출 (최초 유효한 블록 채택)
        if common_raw and not common_block:
            c_items = parse_items(common_raw)
            if len(c_items) == 10:
                common_block = {
                    "title": "<공통 법적 교육내용>",
                    "items": c_items
                }

        w_items = parse_items(work_raw)
        work_obj = {
            "id": f"w{no:02d}",
            "no": no,
            "sheet": sname,
            "label": label,
            "items": w_items,
            "etc": parse_etc(raw_etc),
            "status": "확정"
        }
        works.append(work_obj)

    wb.close()

    # 시트 21번 예외 처리:
    # 사용자 결정(2026-11-05): 21번 "터널안에서의 굴착작업"은 22번 "2M이상 암석굴착"과 내용이 같다고 확인됨.
    # 이에 따라 22번의 items를 그대로 복제하여 사용하고, status: "확정", note를 기록한다.
    w21 = next((w for w in works if w["no"] == 21), None)
    w22 = next((w for w in works if w["no"] == 22), None)
    if w21 and w22:
        w21["items"] = list(w22["items"])
        w21["status"] = "확정"
        w21["note"] = "원본 자료의 22번과 동일 내용(사용자 확인 2026-11-05)"

    # 원본 파일 수정시간 불변 검증
    final_mtime = os.path.getmtime(excel_path)
    if initial_mtime != final_mtime:
        raise RuntimeError("경고: 엑셀 원본 파일의 수정 시각이 변경되었습니다!")

    if not common_block:
        raise ValueError("공통 법적 교육내용 10개 항목을 추출하지 못했습니다.")

    output_data = {
        "common": common_block,
        "priority_job_nos": PRIORITY_JOB_NOS,
        "works": works
    }

    # 출력 디렉토리 확인 및 저장
    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(output_data, f, ensure_ascii=False, indent=2)

    print(f"추출 완료: {output_path} (작업 {len(works)}종, 공통 항목 {len(common_block['items'])}개)")

if __name__ == '__main__':
    in_path = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_EXCEL_PATH
    out_path = sys.argv[2] if len(sys.argv) > 2 else DEFAULT_OUTPUT_PATH
    extract(in_path, out_path)

