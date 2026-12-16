"""个人实践新增功能的自动化测试。

覆盖：标签解析、中文索引编码、搜索索引后处理、标签徽章渲染，以及整站构建产物验证。
运行方式：python -m pytest tests/test_site_enhancements.py -v
"""
from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]


def _load_hooks():
    spec = importlib.util.spec_from_file_location('site_hooks', ROOT / 'docs' / 'hooks.py')
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


hooks = _load_hooks()


def test_normalize_tags_variants():
    assert hooks._normalize_tags(None) == []
    assert hooks._normalize_tags('演示, 数学公式，演示') == ['演示', '数学公式']
    assert hooks._normalize_tags(['演示', ' 图表 ', '演示', '']) == ['演示', '图表']


def test_segment_cjk_encodes_chinese_to_ascii_tokens():
    assert hooks._segment_cjk('我的演示') == 'u6211 u7684 u6f14 u793a'
    assert hooks._segment_cjk('Search 演示 docs') == 'Search u6f14 u793a docs'
    assert hooks._segment_cjk('') == ''


def test_page_context_collects_tags_and_post_build_enhances_index(tmp_path):
    site_dir = tmp_path / 'site'
    search_dir = site_dir / 'search'
    search_dir.mkdir(parents=True)
    index_file = search_dir / 'search_index.json'
    index_file.write_text(
        json.dumps(
            {
                'config': {'lang': ['en'], 'min_search_length': 2},
                'docs': [
                    {'title': '我的演示', 'text': '原始中文正文', 'location': 'demo/'},
                    {'title': 'Getting Started', 'text': 'English only text', 'location': 'getting-started/'},
                ],
            },
            ensure_ascii=False,
        ),
        encoding='utf-8',
    )

    hooks.on_pre_build(SimpleNamespace())
    page = SimpleNamespace(url='demo/', meta={'tags': ['演示', '数学公式']})
    hooks.on_page_context({}, page, SimpleNamespace())

    hooks.on_post_build(SimpleNamespace(site_dir=str(site_dir)))

    data = json.loads(index_file.read_text(encoding='utf-8'))
    demo_doc = data['docs'][0]
    english_doc = data['docs'][1]

    assert demo_doc['tags'] == ['演示', '数学公式']
    assert 'tags' not in english_doc
    assert demo_doc['text'].startswith('原始中文正文')
    assert 'u6f14 u793a' in demo_doc['text']
    assert 'u6570 u5b66 u516c u5f0f' in demo_doc['text']
    assert english_doc['text'] == 'English only text'


def test_page_content_renders_tag_banner():
    page = SimpleNamespace(meta={'tags': ['演示', '<script>']})
    html = hooks.on_page_content('<p>正文</p>', page, SimpleNamespace())
    assert html.startswith('<div class="page-tags"')
    assert '<span class="md-tag">演示</span>' in html
    assert '&lt;script&gt;' in html
    assert '<script>' not in html


def test_full_build_outputs_enhancements(tmp_path):
    site_dir = tmp_path / 'site'
    result = subprocess.run(
        [sys.executable, '-m', 'mkdocs', 'build', '--clean', '-d', str(site_dir)],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        encoding='utf-8',
        errors='replace',
    )
    assert result.returncode == 0, result.stderr

    demo_html = (site_dir / 'demo' / 'index.html').read_text(encoding='utf-8')
    assert 'class="arithmatex"' in demo_html
    assert 'class="mermaid"' in demo_html
    assert 'page-tags' in demo_html
    for script in [
        'js/mathjax-config.js',
        'js/load-mathjax.js',
        'js/mermaid-init.js',
        'js/search-enhance.js',
        'js/ai-config.js',
        'js/ai-assistant.js',
    ]:
        assert script in demo_html

    index = json.loads((site_dir / 'search' / 'search_index.json').read_text(encoding='utf-8'))
    demo_entry = next(doc for doc in index['docs'] if doc['location'] == 'demo/')
    assert demo_entry['title'] == '我的演示'
    assert demo_entry['tags'] == ['演示', '数学公式', '图表', '搜索']
    assert 'u6f14 u793a' in demo_entry['text']
    assert index['config']['min_search_length'] == 2