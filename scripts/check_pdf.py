"""Verify the field guide independently of its drawing code."""
from pathlib import Path
import json
import re
import pdfplumber
from pypdf import PdfReader

root = Path(__file__).resolve().parents[1]
version = json.loads((root / 'package.json').read_text(encoding='utf8'))['version']
guide = root / 'output/pdf' / ('Chimera-' + version + '-使用手册.pdf')
reader = PdfReader(guide, strict=True)
assert not reader.is_encrypted
assert reader.metadata.title == f'Chimera {version} 使用手册'
assert len(reader.outline) == len(reader.pages) == 21
assert [reader.get_destination_page_number(item) for item in reader.outline] == list(range(21))
assert not reader.attachments
targets = {p.indirect_reference.idnum: n for n, p in enumerate(reader.pages, 1)}
count = images = 0
contents = []
with pdfplumber.open(guide) as doc:
    for n, (p, visible) in enumerate(zip(reader.pages, doc.pages, strict=True), 1):
        text = p.extract_text()
        assert len(text) > 70, (n, text)
        contents.append(text)
        assert not re.search(r'(?i)(?:users[\\/]|\.local[\\/]|bearer\s|bridge_api_key|isolation-bridge-token|\ufffd|\x00)', text), n
        assert abs(visible.width - 595.276) < 0.1 and abs(visible.height - 841.89) < 0.1
        if n > 2:
            assert '返回目录' in text and reader.outline[n-1].title[5:] in text, n
        for item in (*visible.chars, *visible.images):
            assert 22 < item['x0'] <= item['x1'] < visible.width - 22, (n, item)
            assert 5 < item['top'] <= item['bottom'] < visible.height - 5, (n, item)
        images += len(visible.images)
        assert (len(visible.images) > 0) == (n not in (2, 21)), n
        destinations = []
        for ref in p.get('/Annots', []):
            a = ref.get_object()
            assert a['/Subtype'] == '/Link' and '/A' not in a
            destinations.append(targets[a['/Dest'][0].idnum])
            x0, y0, x1, y1 = a['/Rect']
            assert 0 <= x0 < x1 <= visible.width and 0 <= y0 < y1 <= visible.height
        assert destinations == (list(range(3,22)) if n == 2 else [2]), (n, destinations)
        count += len(destinations)
for term in ('Chimera.lnk','persistent','我自己批准','帮我批准','专用目录','投递结果未知','下一轮发送','回收站','插件与技能','提示音','自动派活'):
    assert term in ''.join(''.join(contents).split()), term
print('OK:', len(contents), 'pages,', len(reader.outline), 'bookmarks,', count, 'local links,', images, 'captures')
