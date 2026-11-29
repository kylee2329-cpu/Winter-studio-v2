#!/usr/bin/env python3
"""장면 레이어 생성기 (배경 그림을 바꿀 때만 다시 실행).

    pip install opencv-python-headless
    python3 tools/build_layers.py [미리보기_폴더]

입력 : assets/office.jpg (1672x941)
출력 : assets/glass-mask.png  천창+통창 유리 알파 (BOX 영역, 유리=불투명)
       assets/plate.jpg       흔들리는 것(앞쪽 전나무·덩굴)을 지운 전체 배경
       assets/trees.png       창밖 앞쪽 전나무 RGBA (TBOX 영역)
       assets/vine.png        책장 덩굴 잎 RGBA (VBOX 영역)

정지 상태에서는 레이어*alpha + plate*(1-alpha) 가 원본과 같도록 색을 맞춘다.
좌표 상자는 js/scene.js 의 BOX / TBOX / VBOX 와 같아야 한다.
"""
import sys
import cv2
import numpy as np

BOX = (288, 0, 1384, 756)      # 유리 전체(천창 + 통창)
TBOX = (504, 0, 1168, 564)     # 흔들리는 전나무
VBOX = (0, 0, 264, 348)        # 덩굴

im = cv2.imread('assets/office.jpg')
H, W = im.shape[:2]
f = im.astype(np.float32)
X, Y = np.meshgrid(np.arange(W, dtype=np.float32), np.arange(H, dtype=np.float32))


def ss(e0, e1, x):
    t = np.clip((x - e0) / float(e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def fill_from(src, known, sigmas=(160, 80, 40, 20, 10, 5, 2.5)):
    """known(0..1) 가중치가 있는 화소에서 거친→고운 순서로 번지게 채운 그림"""
    out = None
    for s in sigmas:
        wsum = cv2.GaussianBlur(known, (0, 0), s)
        est = cv2.GaussianBlur(src * known[..., None], (0, 0), s) / np.maximum(wsum, 1e-5)[..., None]
        if out is None:
            out = est
        else:
            c = np.clip((wsum - 0.10) / 0.25, 0, 1)[..., None]
            out = out * (1 - c) + est * c
    return out


# ------------------------------------------------------------ 1) 유리 마스크
b, g, r = f[..., 0], f[..., 1], f[..., 2]
blue = np.clip((b - r - 6) / 14.0, 0, 1)
sill = 636 + (X - 505) * 0.1030                       # 통창 아래 문턱선
region = (Y < sill) & ((X >= 503) | ((Y < 305) & (X > 285)))
glass = ((blue > 0.5) & region).astype(np.uint8)
# 유리 안의 흰 눈 점(파랗지 않아 구멍이 됨)을 메운다: 작은 구멍만
holes = cv2.connectedComponentsWithStats((1 - glass).astype(np.uint8), connectivity=4)
n, lab, stats, _ = holes
small = np.isin(lab, np.where(stats[:, cv2.CC_STAT_AREA] < 220)[0])
glass[small] = 1
# 유리 밖의 작은 파란 조각 제거
n, lab, stats, _ = cv2.connectedComponentsWithStats(glass, connectivity=4)
tiny = np.isin(lab, np.where(stats[:, cv2.CC_STAT_AREA] < 400)[0])
glass[tiny] = 0
galpha = cv2.GaussianBlur(glass.astype(np.float32), (0, 0), 0.8)
bx, by, bw, bh = BOX
mask_rgba = np.zeros((bh, bw, 4), np.uint8)
mask_rgba[..., :3] = 255
mask_rgba[..., 3] = (galpha[by:by + bh, bx:bx + bw] * 255).astype(np.uint8)
cv2.imwrite('assets/glass-mask.png', mask_rgba, [cv2.IMWRITE_PNG_COMPRESSION, 9])
glass_b = glass.astype(bool)
glass_in = cv2.erode(glass, np.ones((5, 5), np.uint8)).astype(bool)

plate = f.copy()


def mirror_fill(img, hole, done, maxrun):
    hh, ww = hole.shape
    for y in range(hh):
        row = hole[y]
        if not row.any():
            continue
        x = 0
        while x < ww:
            if not row[x]:
                x += 1
                continue
            x0 = x
            while x < ww and row[x]:
                x += 1
            x1 = x
            nrun = x1 - x0
            if nrun > maxrun:
                continue
            mid = x0 if x0 == 0 else (x1 if x1 == ww else x0 + nrun // 2)
            for xx in range(x0, x1):
                src = (x0 - 1 - (xx - x0)) if xx < mid else (x1 + (x1 - 1 - xx))
                if 0 <= src < ww and not row[src]:
                    img[y, xx] = img[y, src]
                    done[y, xx] = True


# ------------------------------------------------------------ 2) 전나무
tx, ty, tw, th = TBOX
frame = ~glass_in
view = cv2.inpaint(im, (frame & region).astype(np.uint8) * 255, 5, cv2.INPAINT_TELEA)
gray = cv2.cvtColor(view, cv2.COLOR_BGR2GRAY)
med = cv2.medianBlur(gray, 9)                          # 눈 점 제거
k11 = np.ones((11, 11), np.uint8)
tex = cv2.dilate(med, k11).astype(np.float32) - cv2.erode(med, k11).astype(np.float32)
tree = (cv2.GaussianBlur(tex, (0, 0), 3) > 16).astype(np.uint8)
tree = cv2.morphologyEx(tree, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31)))
tree = cv2.morphologyEx(tree, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)))
n, lab, stats, _ = cv2.connectedComponentsWithStats(tree, connectivity=8)
tree[np.isin(lab, np.where(stats[:, cv2.CC_STAT_AREA] < 2500)[0])] = 0
tree = cv2.dilate(tree, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
key = cv2.GaussianBlur(tree.astype(np.float32), (0, 0), 3.0)
# 왼쪽 무리(x 504~1012) + 오른쪽 큰 전나무(x 1290~), 통창 위 들보 아래부터
top = 322 - (X - 505) * 0.305                          # 통창 윗변(들보 아랫선)
inwin = ss(0, 10, Y - top)
left = ss(504, 512, X) * (1 - ss(985, 1015, X))
right = ss(1285, 1325, X)
reg = np.clip(left + right, 0, 1) * inwin * (1 - ss(400, 560, Y))
reg_a = ss(0.0, 0.5, reg)
reg_p = ss(0.5, 1.0, reg)
alpha = key * reg_a
vf = view.astype(np.float32)
known = ((1 - key) ** 2) * (glass_in & (Y > top)).astype(np.float32)
fill = fill_from(vf, known)
um = (key * reg_p)[..., None]
tplate = vf * (1 - um) + fill * um
gsel = glass_b[..., None]
plate = np.where(gsel, tplate, plate)
plate8 = np.clip(plate, 0, 255).astype(np.uint8)
pl = plate8.astype(np.float32)
A = alpha[..., None]
F = np.where(A > 0.03, (vf - (1 - A) * pl) / np.maximum(A, 0.03), vf)
rgba = np.dstack([np.clip(F, 0, 255), alpha * 255]).astype(np.uint8)
hole = ~glass_b
done = np.zeros((H, W), bool)
mirror_fill(rgba, hole, done, 40)
rgba[hole & ~done] = 0
rgba[rgba[..., 3] < 8] = 0
trees = rgba[ty:ty + th, tx:tx + tw]
cv2.imwrite('assets/trees.png', trees, [cv2.IMWRITE_PNG_COMPRESSION, 9])

# ------------------------------------------------------------ 3) 덩굴
vx, vy, vw, vh = VBOX
# 잎: 초록이 빨강에 견줘 충분하고(나무·조명은 빨강이 훨씬 큼) 파랑보다 큰 화소(흰·남색 책 제외)
vkey = np.clip((g - 0.80 * r) / 10.0, 0, 1) * np.clip((g - b - 8) / 14.0, 0, 1)
vkey = cv2.morphologyEx(vkey, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
vkey = cv2.GaussianBlur(vkey, (0, 0), 0.8)
vreg = (1 - ss(244, 262, X)) * (1 - ss(318, 345, Y)) * ((X < 264) & (Y < 348))
vreg_a = ss(0.0, 0.5, vreg)
vreg_p = ss(0.5, 1.0, vreg)
vkey[vkey < 0.04] = 0
valpha = vkey * vreg_a
vknown = (1 - vkey) ** 3
vfill = fill_from(f, vknown, sigmas=(40, 20, 10, 5, 2.5))
gone = cv2.dilate((vkey > 0.04).astype(np.uint8), np.ones((5, 5), np.uint8)).astype(np.float32)
um = (cv2.GaussianBlur(gone, (0, 0), 1.0) * vreg_p)[..., None]
vsel = ((X < 264) & (Y < 348))[..., None]
plate = np.where(vsel, f * (1 - um) + vfill * um, plate8.astype(np.float32))
plate8 = np.clip(plate, 0, 255).astype(np.uint8)
pl = plate8.astype(np.float32)
A = valpha[..., None]
F = np.where(A > 0.03, (f - (1 - A) * pl) / np.maximum(A, 0.03), f)
vrgba = np.dstack([np.clip(F, 0, 255), valpha * 255]).astype(np.uint8)
vrgba[vrgba[..., 3] < 8] = 0
cv2.imwrite('assets/vine.png', vrgba[vy:vy + vh, vx:vx + vw], [cv2.IMWRITE_PNG_COMPRESSION, 9])

cv2.imwrite('assets/plate.jpg', plate8, [cv2.IMWRITE_JPEG_QUALITY, 90])

# ------------------------------------------------------------ 검증
full = np.zeros((H, W, 4), np.float32)
full[ty:ty + th, tx:tx + tw] = trees
full[vy:vy + vh, vx:vx + vw] = np.maximum(full[vy:vy + vh, vx:vx + vw], vrgba[vy:vy + vh, vx:vx + vw])
Af = full[..., 3:4] / 255
rec = Af * full[..., :3] + (1 - Af) * pl
chk = glass_in | (X < 264) & (Y < 348)
e = np.abs(rec - f)[chk]
print('정지 상태 오차: 평균 %.2f / 99%% %.1f' % (e.mean(), np.percentile(e, 99)))
if len(sys.argv) > 1:
    o = sys.argv[1]
    cv2.imwrite(o + '/mask.png', (galpha * 255).astype(np.uint8))
    cv2.imwrite(o + '/talpha.png', rgba[..., 3])
    cv2.imwrite(o + '/valpha.png', cv2.resize(vrgba[vy:vy + vh, vx:vx + vw, 3], None, fx=3, fy=3))
    cv2.imwrite(o + '/plate.jpg', plate8)
    M = np.float32([[1, 0, 7], [0, 1, 0]])
    sh = cv2.warpAffine(full, M, (W, H))
    As = sh[..., 3:4] / 255
    comp = As * sh[..., :3] + (1 - As) * pl
    comp = np.where(glass_b[..., None] | vsel, comp, f)
    cv2.imwrite(o + '/shift7.jpg', comp.astype(np.uint8))
