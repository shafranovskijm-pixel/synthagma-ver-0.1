"""Render four pinned public-original fixture INSERTs; no SQL execution, old runner import or network."""
from pathlib import Path
import hashlib
import re

SOURCE_PATH = 'supabase/tests/rtn-answers-on-demand/standalone-template.sql'
SOURCE_SHA256 = '6baf937a635d096d64a39989d97dca7e6b6a0b0d6d350dab0e93ff65020b64f8'
PLACEHOLDER = '-- MANAGED_BRIDGE_CAPTURED_B11_PREREQUISITES_PLACEHOLDER'
TABLE_STATEMENT_SHA256 = (
    ('sources', '3e50b6d453e11ddf44e35640b87914d8485c4e76fe31f76dde51abd403f86603'),
    ('banks', '0b10b87931d1fb5d01c0803872b12982bc87c814a796750d510c6b129768530b'),
    ('source_revisions', '16f5cc457002ea560099b630943eeafce9b2516106101bccbc4ea8aa1a0f2fde'),
    ('bank_revisions', '175b46f3cadfde3d34d7aa5debe171d8274909eeb5549a84bd0eca3a53b043c2'),
)


def expand_captured_b11_fixture(sql: str, repository_root: Path):
    """Return expanded SQL and an exact input/statement/executed-text hash receipt."""
    if sql.count(PLACEHOLDER) != 1:
        raise RuntimeError('Exactly one captured B1.1 fixture placeholder is required')
    root = repository_root.resolve()
    source_path = (root / SOURCE_PATH).resolve()
    if not source_path.is_relative_to(root) or not source_path.is_file():
        raise RuntimeError('Only the already tracked qualified B1.1 fixture source is allowed')
    source_bytes = source_path.read_bytes()
    if hashlib.sha256(source_bytes).hexdigest() != SOURCE_SHA256:
        raise RuntimeError('Qualified existing B1.1 fixture source changed')
    source = source_bytes.decode('utf-8-sig').replace('\r\n', '\n')
    statements = []
    for table, expected in TABLE_STATEMENT_SHA256:
        match = re.search(r'^INSERT INTO rtn_private\.' + table + r'\([^\n]+', source, re.M)
        statement = match.group() if match else ''
        if not statement.endswith(';') or hashlib.sha256(statement.encode('utf-8')).hexdigest() != expected:
            raise RuntimeError('Captured B1.1 fixture statement changed: ' + table)
        statements.append(statement)
    rendered = sql.replace(PLACEHOLDER, '\n\n'.join(statements))
    return rendered, {
        'source_path': SOURCE_PATH, 'source_sha256': SOURCE_SHA256,
        'statement_sha256_lf': [expected for _, expected in TABLE_STATEMENT_SHA256],
        'statement_count': len(statements), 'placeholder_replacements': 1,
        'executed_sql_utf8_lf_sha256': hashlib.sha256(rendered.encode('utf-8')).hexdigest(),
        'copied_public_originals_only': True, 'no_old_test_or_runner_executed': True,
    }
