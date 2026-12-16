#!/usr/bin/env python3
"""Documentation integrity check and traceability generator.

Standard library only.

    python tools/check_docs.py            check; exit code 1 if there are errors
    python tools/check_docs.py --write    also regenerate docs/traceability.md
    python tools/check_docs.py --strict   also fail if a Must requirement has no task or test

Checks
  * every referenced ID is defined somewhere (templates and docs/process are not scanned for references)
  * no ID is defined twice
  * every functional requirement has exactly one owning module, and the owner is a known module
  * every active FR and NFR has at least one acceptance criterion
  * (information, or error with --strict) Must requirements without a task or a test case
"""
import collections
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DOCS = ROOT / 'docs'
MODULES = ['AUD', 'SET', 'AUTH', 'CAND', 'INT', 'VIS', 'CHK', 'EXT', 'TIME', 'NOT', 'DASH', 'PRIV']

ID_RE = re.compile(
    r'\b(?:AC-N?FR-[A-Z]+-\d+-\d+'
    r'|N?FR-[A-Z]+-\d+|BR-[A-Z]-\d+|EC-[A-Z]+-\d+'
    r'|OQ-\d+|DEC-\d+|DD-\d+|SC-\d+|ADR-\d{4}|CR-\d{3}'
    r'|RV-(?:[A-Z0-9]+-)?\d+|T-[A-Z]+-\d+|TC-[A-Z]+-\d+)\b')
ROW_DEF = re.compile(r'^\|\s*(' + ID_RE.pattern + r')\s*\|')
BOLD_DEF = re.compile(r'^\*\*(' + ID_RE.pattern + r')\*\*')


def read(path):
    return path.read_text(encoding='utf-8')


# An ID counts as *defined* only in its home document; elsewhere a table row that starts with the ID
# (for example the ownership matrix) is just a reference.
HOMES = [
    (re.compile(r'^(?:AC-)'), lambda rel: rel == 'requirements/acceptance-criteria.md'),
    (re.compile(r'^N?FR-'), lambda rel: rel == 'requirements/requirements.md'),
    (re.compile(r'^BR-'), lambda rel: rel == 'requirements/business-rules.md'),
    (re.compile(r'^EC-'), lambda rel: rel == 'requirements/edge-cases.md'),
    (re.compile(r'^(?:OQ|DEC)-'), lambda rel: rel == 'requirements/open-questions.md'),
    (re.compile(r'^RV-'), lambda rel: rel.endswith('review.md')),
    (re.compile(r'^(?:DD|SC)-'), lambda rel: rel == 'scope/module-breakdown.md'),
    (re.compile(r'^ADR-'), lambda rel: rel == 'adr/README.md'),
    (re.compile(r'^CR-'), lambda rel: rel == 'process/change-control.md'),
    (re.compile(r'^T-'), lambda rel: rel.startswith('modules/') and rel.endswith('/tasks.md')),
    (re.compile(r'^TC-'), lambda rel: rel.startswith('modules/') and rel.endswith('/tests.md')),
]


def is_home(identifier, rel):
    for pattern, test in HOMES:
        if pattern.match(identifier):
            return test(rel)
    return False


def doc_files():
    return sorted(p for p in DOCS.rglob('*.md') if 'templates' not in p.parts and p.name != 'traceability.md')


def main():
    write = '--write' in sys.argv
    strict = '--strict' in sys.argv
    errors, infos = [], []
    files = doc_files()

    definitions = collections.defaultdict(list)   # id -> [relative file]
    references = collections.defaultdict(set)     # id -> {relative file}
    for p in files:
        rel = p.relative_to(DOCS).as_posix()
        seen_here = set()
        for line in read(p).splitlines():
            m = ROW_DEF.match(line) or BOLD_DEF.match(line)
            if m and is_home(m.group(1), rel):
                if m.group(1) in seen_here:
                    errors.append('%s: %s is defined twice in the same file' % (rel, m.group(1)))
                else:
                    seen_here.add(m.group(1))
                    definitions[m.group(1)].append(rel)
            if not rel.startswith('process/'):
                for i in ID_RE.findall(line):
                    references[i].add(rel)
        am = re.match(r'(ADR-\d{4})-', p.name)
        if am:                                   # an ADR file defines its own ID
            definitions[am.group(1)].append(rel)
            if am.group(1) not in read(DOCS / 'adr' / 'README.md'):
                errors.append('%s has no row in adr/README.md' % am.group(1))

    for i, where in definitions.items():
        unique = sorted(set(where))
        if len(unique) > 1 and not i.startswith('ADR-'):
            errors.append('%s is defined in several files: %s' % (i, ', '.join(unique)))
    for i, where in sorted(references.items()):
        if i not in definitions:
            errors.append('undefined ID %s (used in %s)' % (i, ', '.join(sorted(where))))

    # requirements
    req = read(DOCS / 'requirements' / 'requirements.md')
    frs, nfrs = {}, set()
    for line in req.splitlines():
        m = re.match(r'^\|\s*(FR-[A-Z]+-\d+)\s*\|', line)
        if m:
            cells = [c.strip() for c in line.strip().strip('|').split('|')]
            if len(cells) == 5:
                frs[m.group(1)] = cells[2]          # priority: Must / Should / Could / dash
            else:
                errors.append('requirements.md: unexpected column count for %s' % m.group(1))
        m = re.match(r'^\|\s*(NFR-[A-Z]+-\d+)\s*\|', line)
        if m:
            nfrs.add(m.group(1))

    # ownership table in the module breakdown
    owner, support = {}, {}
    mb = read(DOCS / 'scope' / 'module-breakdown.md')
    for line in mb.splitlines():
        m = re.match(r'^\|\s*(FR-[A-Z]+-\d+)\s*\|\s*([A-Z]+)\s*\|\s*(.*?)\s*\|\s*(\S+)\s*\|$', line)
        if m:
            owner[m.group(1)] = m.group(2)
            support[m.group(1)] = m.group(3)
    for fr in frs:
        if fr not in owner:
            errors.append('%s has no owning module in scope/module-breakdown.md' % fr)
    for fr, mod in owner.items():
        if fr not in frs:
            errors.append('%s is in the ownership table but not in requirements.md' % fr)
        if mod not in MODULES:
            errors.append('%s has unknown owner module %s' % (fr, mod))

    # acceptance criteria
    ac_text = read(DOCS / 'requirements' / 'acceptance-criteria.md')
    ac_by_req = collections.defaultdict(list)
    for line in ac_text.splitlines():
        m = re.match(r'^\|\s*(AC-((?:N?FR)-[A-Z]+-\d+)-\d+)\s*\|', line)
        if m:
            ac_by_req[m.group(2)].append(m.group(1))
    for fr, pri in sorted(frs.items()):
        if pri not in ('—', '-') and not ac_by_req.get(fr):
            errors.append('%s (%s) has no acceptance criterion' % (fr, pri))
    for n in sorted(nfrs):
        if not ac_by_req.get(n):
            errors.append('%s has no acceptance criterion' % n)

    # tasks and tests (Phase 6 onward)
    tasks_for, tests_for = collections.defaultdict(list), collections.defaultdict(list)
    for tf in sorted((DOCS / 'modules').glob('*/tasks.md')):
        for line in read(tf).splitlines():
            m = re.match(r'^\|\s*(T-[A-Z]+-\d+)\s*\|', line)
            if m:
                for i in ID_RE.findall(line):
                    if i.startswith(('FR-', 'NFR-')):
                        tasks_for[i].append(m.group(1))
    for tf in sorted((DOCS / 'modules').glob('*/tests.md')):
        for line in read(tf).splitlines():
            m = re.match(r'^\|\s*(TC-[A-Z]+-\d+)\s*\|', line)
            if m:
                for i in ID_RE.findall(line):
                    req_id = re.match(r'AC-((?:N?FR)-[A-Z]+-\d+)-\d+$', i)
                    if req_id:
                        tests_for[req_id.group(1)].append(m.group(1))
                    elif i.startswith(('FR-', 'NFR-')):
                        tests_for[i].append(m.group(1))
    musts = [fr for fr, pri in frs.items() if pri == 'Must']
    no_task = [fr for fr in musts if not tasks_for.get(fr)]
    no_test = [fr for fr in musts if not tests_for.get(fr)]
    for label, missing in (('task', no_task), ('test case', no_test)):
        message = 'Must requirements without a %s: %d of %d' % (label, len(missing), len(musts))
        if missing and strict:
            errors.append(message + ' (' + ', '.join(missing) + ')')
        else:
            infos.append(message)

    # Coverage of acceptance criteria by test cases, and of edge cases by module specs or tests.
    def expand_ranges(text):
        found = set(ID_RE.findall(text))
        for m in re.finditer(r'\b(EC-[A-Z]+)-(\d+)\s+to\s+(?:EC-[A-Z]+-)?(\d+)\b', text):
            for n in range(int(m.group(2)), int(m.group(3)) + 1):
                found.add('%s-%02d' % (m.group(1), n))
        return found
    test_text = ' '.join(read(f) for f in sorted((DOCS / 'modules').glob('*/tests.md')))
    spec_text = ' '.join(read(f) for f in sorted((DOCS / 'modules').glob('*/*.md')))
    ac_seen, ec_seen = expand_ranges(test_text), expand_ranges(spec_text)
    ac_missing, ec_missing = [], []
    for line in read(DOCS / 'requirements' / 'acceptance-criteria.md').split('\n'):
        m = re.match(r'^\|\s*(AC-[A-Z]+-[A-Z]+-\d+-\d+)\s*\|', line)
        if m and '~~' not in line and m.group(1) not in ac_seen:
            ac_missing.append(m.group(1))
    for line in read(DOCS / 'requirements' / 'edge-cases.md').split('\n'):
        m = re.match(r'^\|\s*(EC-[A-Z]+-\d+)\s*\|', line)
        if m and '~~' not in line and 'ithdrawn' not in line and m.group(1) not in ec_seen:
            ec_missing.append(m.group(1))
    for label, missing in (('acceptance criteria not covered by any test case', ac_missing),
                           ('edge cases not named in any module document', ec_missing)):
        message = '%s: %d' % (label[0].upper() + label[1:], len(missing))
        if missing and strict:
            errors.append(message + ' (' + ', '.join(missing) + ')')
        else:
            infos.append(message + (' (' + ', '.join(missing) + ')' if missing else ''))

    if write:
        out = ['# Traceability Matrix', '',
               '> Generated by `tools/check_docs.py --write`. Do not edit by hand.', '',
               'Requirement → owning module → acceptance criteria → tasks → test cases. Tasks and test cases appear once the module documents exist (Phase 6).', '',
               '## Functional requirements', '',
               '| Requirement | Priority | Owner | Acceptance criteria | Tasks | Test cases |', '|---|---|---|---|---|---|']
        for fr in sorted(frs, key=lambda x: (x.split('-')[1], int(x.split('-')[2]))):
            out.append('| %s | %s | %s | %s | %s | %s |' % (
                fr, frs[fr], owner.get(fr, '?'),
                ', '.join(ac_by_req.get(fr, [])) or '—',
                ', '.join(sorted(set(tasks_for.get(fr, [])))) or '—',
                ', '.join(sorted(set(tests_for.get(fr, [])))) or '—'))
        out += ['', '## Non-functional requirements', '',
                '| Requirement | Acceptance criteria | Tasks | Test cases |', '|---|---|---|---|']
        for n in sorted(nfrs):
            out.append('| %s | %s | %s | %s |' % (
                n, ', '.join(ac_by_req.get(n, [])) or '—',
                ', '.join(sorted(set(tasks_for.get(n, [])))) or '—',
                ', '.join(sorted(set(tests_for.get(n, [])))) or '—'))
        (DOCS / 'traceability.md').write_text('\n'.join(out) + '\n', encoding='utf-8', newline='\n')
        infos.append('wrote docs/traceability.md')

    print('Documents scanned: %d   IDs defined: %d   FR: %d   NFR: %d' % (len(files), len(definitions), len(frs), len(nfrs)))
    for i in infos:
        print('info:  ' + i)
    for e in errors:
        print('ERROR: ' + e)
    print('%d error(s)' % len(errors))
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
