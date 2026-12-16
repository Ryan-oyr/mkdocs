from __future__ import annotations

import json
import re
from html import escape
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from mkdocs.config.defaults import MkDocsConfig
    from mkdocs.structure.nav import Page


# ---------------------------------------------------------------------------
# 个人实践新增：页面标签收集 + 中文搜索增强（不改动 MkDocs 核心源码，全部通过钩子完成）
# ---------------------------------------------------------------------------

# 匹配 CJK 统一表意文字（含扩展 A 区与兼容区）
_CJK_RE = re.compile(r'[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]')

# 页面 url -> 标签列表，构建期间由钩子采集，供 on_post_build 写入搜索索引
_page_tags: dict[str, list[str]] = {}


def _normalize_tags(value: Any) -> list[str]:
    """把 front matter 中的 tags 统一规整为去重后的字符串列表。"""
    if value is None:
        return []
    if isinstance(value, str):
        raw = re.split(r'[,，\s]+', value)
    elif isinstance(value, (list, tuple)):
        raw = [str(item) for item in value]
    else:
        raw = [str(value)]

    tags: list[str] = []
    for item in raw:
        tag = item.strip()
        if tag and tag not in tags:
            tags.append(tag)
    return tags


def _segment_cjk(text: str) -> str:
    """把每个汉字编码为 ASCII 词元 ``u<十六进制码点>``（如“演” -> ``u6f14``）。

    Lunr 默认的 trimmer 会过滤非 \\w 字符，中文单字会被直接丢弃；转成 ASCII 词元后
    可以走通默认分词/裁剪/词干流程。前端 search-enhance.js 用同样的编码把中文查询
    拆成单字 AND 查询（如“演示” -> ``+u6f14 +u793a``），从而在不依赖 Node.js/jieba
    的前提下实现中文检索。
    """
    if not text:
        return ''
    encoded = _CJK_RE.sub(lambda m: f' u{ord(m.group(0)):04x} ', text)
    return re.sub(r'\s+', ' ', encoded).strip()


def _get_language_of_translation_file(path: Path) -> str:
    with path.open(encoding='utf-8') as f:
        translation_line = f.readline()
    m = re.search('^# (.+) translations ', translation_line)
    assert m
    return m[1]


def on_pre_build(config: MkDocsConfig, **kwargs) -> None:
    """每次构建前清空标签缓存，避免多次构建之间相互污染。"""
    _page_tags.clear()


def on_page_context(context, page: Page, config: MkDocsConfig, **kwargs) -> None:
    """采集页面标签，key 为页面 url（与搜索索引中页面级条目的 location 一致）。"""
    tags = _normalize_tags(page.meta.get('tags'))
    if tags:
        _page_tags[page.url] = tags


def on_page_content(html: str, page: Page, config: MkDocsConfig, **kwargs) -> str:
    """在正文顶部渲染标签徽章，便于读者看到并验证 tags 元数据。"""
    tags = _normalize_tags(page.meta.get('tags'))
    if not tags:
        return html
    chips = ''.join(f'<span class="md-tag">{escape(tag)}</span>' for tag in tags)
    banner = (
        '<div class="page-tags" aria-label="页面标签">'
        '<span class="page-tags-label">标签：</span>'
        f'{chips}</div>\n'
    )
    return banner + html


def on_post_build(config: MkDocsConfig, **kwargs) -> None:
    """构建结束后增强搜索索引：写入 tags 字段，并为中文内容生成单字索引。

    说明：MkDocs 内置搜索依赖的 Lunr Languages 并不支持中文（官方文档亦明确说明），
    因此这里在构建产物 search_index.json 上做后处理：
      1. 页面级条目补充 ``tags`` 字段；
      2. 若条目包含中文，则在 text 末尾追加一份“单字空格分隔”的检索文本，
         既保证索引能命中中文单字/短词，又不影响结果摘要显示原文。
    """
    index_path = Path(config.site_dir) / 'search' / 'search_index.json'
    if not index_path.exists():
        return

    try:
        data = json.loads(index_path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return

    docs = data.get('docs')
    if not isinstance(docs, list):
        return

    for doc in docs:
        if not isinstance(doc, dict):
            continue
        location = doc.get('location') or ''
        tags = _page_tags.get(location, [])
        if tags:
            doc['tags'] = tags

        title = doc.get('title') or ''
        text = doc.get('text') or ''
        tag_text = ' '.join(tags)
        combined = ' '.join(part for part in (title, tag_text, text) if part)
        if not _CJK_RE.search(combined):
            continue

        # 检索专用文本：标题、标签与正文都转为单字分隔形式，置于 text 末尾，
        # 摘要取 text 前 200 字符，因此读者看到的仍是正常排版的中文。
        searchable = _segment_cjk(combined)
        doc['text'] = f'{text} {searchable}'.strip()

    index_path.write_text(
        json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(',', ':')),
        encoding='utf-8',
    )


def on_page_markdown(markdown: str, page: Page, config: MkDocsConfig, **kwargs) -> str | None:
    if page.file.src_uri == 'user-guide/choosing-your-theme.md':
        here = Path(config.config_file_path).parent

        def replacement(m: re.Match) -> str:
            lines = []
            for d in sorted(here.glob(m[2])):
                lang = _get_language_of_translation_file(Path(d, 'LC_MESSAGES', 'messages.po'))
                lines.append(f'{m[1]}`{d.name}`: {lang}')
            return '\n'.join(lines)

        return re.sub(
            r'^( *\* )\(see the list of existing directories `(.+)`\)$',
            replacement,
            markdown,
            flags=re.MULTILINE,
        )