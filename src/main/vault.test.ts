import { describe, expect, test, beforeEach, afterEach } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// APFS is case-insensitive by default: case-variant names cannot coexist on a
// case-insensitive volume, so the case-duplicate fixtures below only build on a
// case-sensitive one. Branch assertions on the volume's sensitivity.
const caseSensitiveVolume = (() => {
  const probe = mkdtempSync(join(tmpdir(), 'inkfish-cs-probe-'))
  try {
    mkdirSync(join(probe, 'case-probe'), { recursive: true })
    mkdirSync(join(probe, 'CASE-PROBE'), { recursive: true })
    return readdirSync(probe).length === 2
  } catch {
    return true
  } finally {
    rmSync(probe, { recursive: true, force: true })
  }
})()

let dir = ''
let dataDir = ''

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'inkfish-vault-'))
  dataDir = mkdtempSync(join(tmpdir(), 'inkfish-data-'))
  process.env['INKFISH_VAULT'] = dir
  process.env['INKFISH_DATA'] = dataDir
})

afterEach(async () => {
  const db = await import('./db')
  db.closeDb()
  rmSync(dir, { recursive: true, force: true })
  rmSync(dataDir, { recursive: true, force: true })
  delete process.env['INKFISH_VAULT']
  delete process.env['INKFISH_DATA']
})

async function vault(): Promise<typeof import('./vault')> {
  return import('./vault')
}

describe('frontmatter', () => {
  test('round-trips data + body', async () => {
    const v = await vault()
    const md = `${v.stringifyFrontmatter({ id: 'x', tags: ['a', 'b'], n: 3 })}hello\n`
    const [fm, body] = v.parseFrontmatter(md)
    expect(fm['id']).toBe('x')
    expect(fm['tags']).toEqual(['a', 'b'])
    expect(body).toBe('hello\n')
  })

  test('plain text has no frontmatter', async () => {
    const v = await vault()
    const [fm, body] = v.parseFrontmatter('just text')
    expect(fm).toEqual({})
    expect(body).toBe('just text')
  })
  test('portable display title round-trips without changing other metadata or the body', async () => {
    const v = await vault()
    const file = '---\nid: note-1\ntags: [work]\n---\n# Body heading\ntext\n'
    const title = 'Trip: Japan "2026" \\notes'
    const titled = v.setFrontmatterTitle(file, title)
    expect(v.parseFrontmatter(titled)[0]['title']).toBe(title)
    expect(titled).toContain('id: note-1')
    expect(titled).toContain('tags: [work]\n---\n# Body heading\ntext\n')
    expect(v.setFrontmatterTitle(titled, '')).toBe('---\nid: note-1\ntags: [work]\n---\n# Body heading\ntext\n')
  })
})

describe('inbox', () => {
  test('write → read → list → status', async () => {
    const v = await vault()
    const paths = v.ensureVault()
    const { item } = v.writeInboxItem({ kind: 'text', raw: 'hello #t', source: 'tray' }, paths)
    expect(item.status).toBe('inbox')
    expect(item.projectHint).toBe('auto')
    const back = v.readInboxItem(item.id, paths)
    expect(back?.raw).toBe('hello #t')
    expect(v.listInbox(paths)).toHaveLength(1)
    expect(v.setInboxStatus(item.id, 'ready', paths)).toBe(true)
    expect(v.readInboxItem(item.id, paths)?.status).toBe('ready')
    expect(v.setInboxStatus('nope', 'ready', paths)).toBe(false)
  })
})

describe('projects + routing', () => {
  test('fresh vault has no folders (nothing seeded), create, route, undo keeps raw', async () => {
    const v = await vault()
    const paths = v.ensureVault()
    expect(v.listProjects(paths)).toEqual([])
    expect('ensureSeedProjects' in v).toBe(false)
    const p = v.createProject('My Project!')
    expect(p.name).toBe('my-project')
    expect(() => v.createProject('!!!')).toThrow()

    const { item } = v.writeInboxItem({ kind: 'text', raw: 'note body', source: 'tray' }, paths)
    const routed = v.routeToProject(
      {
        inboxId: item.id,
        projectName: 'my-project',
        title: 'Hello World',
        tags: ['x'],
        markdown: 'note body',
        kind: 'text'
      },
      paths
    )
    expect(routed.vaultRel).toMatch(/^my-project\/\d{4}-\d{2}-\d{2}-hello-world\.md$/)

    expect(v.undoRoute(item.id, paths)).toBe(true)
    // Raw inbox file untouched, status reset.
    expect(v.readInboxItem(item.id, paths)?.status).toBe('inbox')
    expect(v.undoRoute('missing', paths)).toBe(false)
  })

  test('append adds a dated, marked section; undo strips just that section', async () => {
    const v = await vault()
    const { mkdirSync, readFileSync, writeFileSync } = await import('node:fs')
    const paths = v.ensureVault()
    mkdirSync(join(paths.root, 'garden'), { recursive: true })
    const original = '---\ntags: [tomatoes]\n---\n# Tomato log\n\nplanted roma seedlings\n'
    writeFileSync(join(paths.root, 'garden', 'Tomato log.md'), original)
    const a = v.writeInboxItem({ kind: 'text', raw: 'first' }, paths).item
    const b = v.writeInboxItem({ kind: 'text', raw: 'second' }, paths).item
    const at = new Date(2026, 9, 23, 14, 2)
    v.appendToNote('garden/Tomato log.md', { inboxId: a.id, markdown: 'tomatoes need staking', at }, paths)
    const firstWrite = readFileSync(join(paths.root, 'garden', 'Tomato log.md'), 'utf8')
    v.appendToNote('garden/Tomato log.md', { inboxId: a.id, markdown: 'tomatoes need staking', at }, paths)
    expect(readFileSync(join(paths.root, 'garden', 'Tomato log.md'), 'utf8')).toBe(firstWrite)
    v.appendToNote('garden/Tomato log.md', { inboxId: b.id, markdown: 'water every morning', at }, paths)
    const text = readFileSync(join(paths.root, 'garden', 'Tomato log.md'), 'utf8')
    expect(text.startsWith(original)).toBe(true)
    expect(text).toContain(`## 2026-10-23 14:02\n<!-- inkfish:inbox ${a.id} -->\ntomatoes need staking\n`)

    const touched: string[] = []
    expect(v.undoRoute(a.id, paths, touched)).toBe(true)
    expect(touched).toEqual(['garden/Tomato log.md'])
    const after = readFileSync(join(paths.root, 'garden', 'Tomato log.md'), 'utf8')
    expect(after).not.toContain('tomatoes need staking')
    expect(after).toContain('water every morning')
    expect(after.startsWith(original)).toBe(true)
    // Undo the other one too: the note is back to exactly what it was.
    v.undoRoute(b.id, paths)
    expect(readFileSync(join(paths.root, 'garden', 'Tomato log.md'), 'utf8')).toBe(original)
    // The note itself is never deleted by an undo, and the raw capture stays.
    expect(v.readInboxItem(a.id, paths)?.raw).toBe('first')
  })

  test('route result is recorded on the inbox capture and cleared by undo', async () => {
    const v = await vault()
    const paths = v.ensureVault()
    const { item } = v.writeInboxItem({ kind: 'text', raw: 'hello' }, paths)
    v.setInboxRoute(
      item.id,
      {
        action: 'review',
        folder: '',
        rel: '',
        reason: 'not sure: 20%, left in inbox',
        confidence: 0.2,
        provider: 'rules',
        suggested: false
      },
      paths
    )
    expect(v.readInboxItem(item.id, paths)?.route).toMatchObject({
      action: 'review',
      reason: 'not sure: 20%, left in inbox'
    })
    v.undoRoute(item.id, paths)
    expect(v.readInboxItem(item.id, paths)?.route).toBeUndefined()
    expect(v.readInboxItem(item.id, paths)?.raw).toBe('hello')
  })

  test('saved new-note proposal details survive inbox reload', async () => {
    const v = await vault()
    const paths = v.ensureVault()
    const { item } = v.writeInboxItem({ kind: 'text', raw: 'original capture' }, paths)
    const proposal = {
      action: 'new' as const,
      folder: '',
      rel: '2026-10-26-dentist-appointment.md',
      reason: 'no match; propose a new note at the vault root',
      confidence: 0.2,
      provider: 'rules',
      suggested: true,
      title: 'Dentist appointment',
      tags: ['personal'],
      markdown: '# Dentist appointment\n\nCall Thursday.\n'
    }
    v.setInboxRoute(item.id, proposal, paths)
    expect(v.readInboxItem(item.id, paths)?.route).toMatchObject(proposal)
    v.setInboxRoute(item.id, null, paths)
    expect(v.readInboxItem(item.id, paths)?.route).toBeUndefined()
  })
})

describe('assets', () => {
  test('save + resolve', async () => {
    const v = await vault()
    const paths = v.ensureVault()
    const rel = v.saveAsset('pic.png', Buffer.from([1, 2, 3]), paths)
    expect(rel).toMatch(/^assets\/\d{4}\/\d{2}\//)
    expect(v.resolveAsset(rel, paths)).toBe(join(paths.root, rel))
  })
})

describe('meeting vtt', () => {
  test('parses speakers + timestamps, builds note', async () => {
    const v = await vault()
    const cues = v.parseVtt(
      'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v Alice>hello</v>\n\n00:00:04.000 --> 00:00:06.000\nBob: ship it\n'
    )
    expect(cues).toEqual([
      { at: '00:00:01.000', speaker: 'Alice', line: 'hello' },
      { at: '00:00:04.000', speaker: 'Bob', line: 'ship it' }
    ])
    const md = v.meetingToMarkdown(cues, 'Standup')
    expect(md).toContain('## Attendees')
    expect(md).toContain('- Alice')
    expect(md).toContain('## Decisions')
    expect(md).toContain('## Actions')
  })
})

describe('slugify', () => {
  test('names become dir-safe slugs', async () => {
    const v = await vault()
    expect(v.slugify('Hello, World!')).toBe('hello-world')
    expect(v.slugify('!!!')).toBe('untitled')
  })
})

describe('vault home', () => {
  test('stored choice round-trips; env beats stored beats default', async () => {
    const v = await vault()
    const cfg = mkdtempSync(join(tmpdir(), 'inkfish-cfg-'))
    try {
      v.setConfigDir(cfg)
      delete process.env['INKFISH_VAULT']
      expect(v.readStoredRoot()).toBeNull()

      const chosen = join(cfg, 'MyVault')
      v.storeRoot(chosen)
      expect(v.readStoredRoot()).toBe(chosen)
      expect(v.resolveVaultRoot()).toBe(chosen)
      expect(v.vaultConfigured()).toBe(true)

      const envDir = mkdtempSync(join(tmpdir(), 'inkfish-env-'))
      try {
        process.env['INKFISH_VAULT'] = envDir
        expect(v.resolveVaultRoot()).toBe(envDir)
        expect(v.envManaged()).toBe(true)
        expect(v.vaultConfigured()).toBe(true)
      } finally {
        delete process.env['INKFISH_VAULT']
        rmSync(envDir, { recursive: true, force: true })
      }
      expect(v.envManaged()).toBe(false)
      expect(v.resolveVaultRoot()).toBe(chosen)
    } finally {
      rmSync(cfg, { recursive: true, force: true })
    }
  })

  test('db lives in app data, never in the notes home', async () => {
    const v = await vault()
    const notes = mkdtempSync(join(tmpdir(), 'inkfish-notes-'))
    const data = mkdtempSync(join(tmpdir(), 'inkfish-data-'))
    try {
      v.setConfigDir('')
      process.env['INKFISH_VAULT'] = notes
      process.env['INKFISH_DATA'] = data
      expect(v.vaultPaths().dbPath).toBe(join(data, 'inkfish.db'))
      expect(v.appDataDir()).toBe(data)
      delete process.env['INKFISH_DATA']
      // No app-data dir → refuse instead of polluting the vault.
      v.setConfigDir('')
      expect(() => v.vaultPaths()).toThrow(/app data dir unavailable/)
    } finally {
      delete process.env['INKFISH_DATA']
      rmSync(notes, { recursive: true, force: true })
      rmSync(data, { recursive: true, force: true })
    }
  })

  test('daily append creates day-log; vault holds finalised outputs only', async () => {
    const v = await vault()
    const { existsSync, readdirSync } = await import('node:fs')
    const cfg = mkdtempSync(join(tmpdir(), 'inkfish-cfg-daily-'))
    try {
      v.setConfigDir(cfg)
      delete process.env['INKFISH_DATA']
      const paths = v.ensureVault()
      expect(existsSync(paths.dailyDir)).toBe(true)
      expect(existsSync(paths.inboxDir)).toBe(true)
      // Vault root: finalised outputs only — no inbox/, daily/, projects/ app dirs.
      const top = readdirSync(paths.root).sort()
      expect(top).toEqual(['assets'])
      // Staging lives in app data.
      expect(paths.inboxDir.startsWith(cfg)).toBe(true)
      expect(paths.dailyDir.startsWith(cfg)).toBe(true)
      const out = v.appendDaily('standup: shipped x', { kind: 'text' }, paths)
      expect(out.vaultRel).toMatch(/^daily\/\d{4}-\d{2}-\d{2}\.md$/)
      expect(existsSync(out.path)).toBe(true)
      const again = v.appendDaily('second update', {}, paths)
      expect(again.vaultRel).toBe(out.vaultRel)
      // Compact entries: front matter, then one plain bullet each — no H1 or time prefix.
      const { readFileSync } = await import('node:fs')
      const body = readFileSync(out.path, 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '')
      expect(body).toBe('- standup: shipped x\n- second update\n')
      // Staging rels resolve into app data, vault rels into the vault.
      expect(v.resolveNoteAbs(out.vaultRel, paths)).toBe(out.path)
      expect(v.resolveNoteAbs('work/n.md', paths)).toBe(join(paths.root, 'work/n.md'))
    } finally {
      rmSync(cfg, { recursive: true, force: true })
    }
  })

  test('legacy vault inbox/daily migrate to staging once', async () => {
    const v = await vault()
    const { writeFileSync, existsSync, mkdirSync, readdirSync } = await import('node:fs')
    const cfg = mkdtempSync(join(tmpdir(), 'inkfish-cfg-migstage-'))
    try {
      v.setConfigDir(cfg)
      delete process.env['INKFISH_DATA']
      const paths = v.ensureVault()
      // Simulate a pre-move vault with working dirs inside it.
      mkdirSync(join(paths.root, 'inbox'), { recursive: true })
      mkdirSync(join(paths.root, 'daily'), { recursive: true })
      writeFileSync(join(paths.root, 'inbox', 'in-old.md'), '# old\n')
      writeFileSync(join(paths.root, 'daily', '2026-01-01.md'), '# day\n')
      const { moved } = v.migrateStaging(paths)
      expect(moved).toBe(2)
      expect(existsSync(join(paths.inboxDir, 'in-old.md'))).toBe(true)
      expect(existsSync(join(paths.dailyDir, '2026-01-01.md'))).toBe(true)
      expect(existsSync(join(paths.root, 'inbox'))).toBe(false)
      expect(existsSync(join(paths.root, 'daily'))).toBe(false)
      expect(readdirSync(paths.root).sort()).toEqual(['assets'])
      // Second run is a no-op.
      expect(v.migrateStaging(paths)).toEqual({ moved: 0, skipped: 0 })
    } finally {
      rmSync(cfg, { recursive: true, force: true })
    }
  })

  test('legacy projects/ container migrates to top-level folders', async () => {
    const v = await vault()
    const { writeFileSync, existsSync, mkdirSync, readdirSync } = await import('node:fs')
    const cfg = mkdtempSync(join(tmpdir(), 'inkfish-cfg-migproj-'))
    try {
      v.setConfigDir(cfg)
      delete process.env['INKFISH_DATA']
      const paths = v.ensureVault()
      // Legacy layout + a colliding top-level folder.
      mkdirSync(join(paths.root, 'projects', 'work'), { recursive: true })
      mkdirSync(join(paths.root, 'Work'), { recursive: true })
      writeFileSync(join(paths.root, 'projects', 'work', 'a.md'), '# A\n')
      writeFileSync(join(paths.root, 'Work', 'a.md'), '# existing\n')
      writeFileSync(join(paths.root, 'projects', 'work', '.a.md.undone'), '# residue\n')
      const { moved } = v.migrateProjects(paths)
      expect(moved).toBe(2)
      expect(existsSync(join(paths.root, 'work', 'a.md'))).toBe(true)
      expect(existsSync(join(paths.root, 'Work', 'a.md'))).toBe(true)
      expect(existsSync(join(paths.root, 'projects'))).toBe(false)
      // No app container dir left; routed notes land top-level.
      const { item } = v.writeInboxItem({ kind: 'text', raw: 'x', source: 'tray' }, paths)
      const routed = v.routeToProject(
        { inboxId: item.id, projectName: 'work', title: 'T', tags: [], markdown: 'x', kind: 'text' },
        paths
      )
      expect(routed.vaultRel).toMatch(/^work\/\d{4}-\d{2}-\d{2}-t\.md$/)
      // On a case-insensitive volume `work` folds into the existing `Work`, so no twin folder.
      expect(readdirSync(paths.root).sort()).toEqual(
        caseSensitiveVolume ? ['Work', 'assets', 'work'] : ['Work', 'assets']
      )
      expect(v.migrateProjects(paths)).toEqual({ moved: 0, skipped: 0 })
    } finally {
      rmSync(cfg, { recursive: true, force: true })
    }
  })

  test('profiles round-trip in app data; switch changes active root', async () => {
    const v = await vault()
    const cfg = mkdtempSync(join(tmpdir(), 'inkfish-cfg-prof-'))
    try {
      v.setConfigDir(cfg)
      const a = mkdtempSync(join(tmpdir(), 'inkfish-prof-a-'))
      const b = mkdtempSync(join(tmpdir(), 'inkfish-prof-b-'))
      try {
        v.saveProfile('work', a)
        v.saveProfile('personal', b)
        expect(
          v
            .listProfiles()
            .map((p) => p.id)
            .sort()
        ).toEqual(['personal', 'work'])
        expect(v.switchProfile('work')).toBe(a)
        expect(v.readStoredRoot()).toBe(a)
      } finally {
        rmSync(a, { recursive: true, force: true })
        rmSync(b, { recursive: true, force: true })
      }
    } finally {
      rmSync(cfg, { recursive: true, force: true })
    }
  })

  test('requireNotes throws before any location is chosen', async () => {
    const v = await vault()
    const { homedir } = await import('node:os')
    const { existsSync } = await import('node:fs')
    // Only meaningful on machines without a pre-existing default vault.
    if (existsSync(join(homedir(), 'Inkfish'))) return
    const cfg = mkdtempSync(join(tmpdir(), 'inkfish-cfg-empty-'))
    try {
      v.setConfigDir(cfg)
      delete process.env['INKFISH_VAULT']
      expect(v.vaultConfigured()).toBe(false)
      expect(() => v.requireNotes()).toThrow(/not chosen/)
    } finally {
      rmSync(cfg, { recursive: true, force: true })
    }
  })

  test('a dev profile default folder never adopts the release ~/Inkfish', async () => {
    const v = await vault()
    const { homedir } = await import('node:os')
    const cfg = mkdtempSync(join(tmpdir(), 'inkfish-cfg-dev-'))
    const name = `Inkfish Dev test ${Date.now()}`
    try {
      v.setConfigDir(cfg)
      delete process.env['INKFISH_VAULT']
      v.setDefaultVaultName(name)
      expect(v.defaultVaultRoot()).toBe(join(homedir(), name))
      expect(v.resolveVaultRoot()).toBe(join(homedir(), name))
      // Whether or not ~/Inkfish exists on this machine, the dev profile isn't "configured" by it.
      expect(v.vaultConfigured()).toBe(false)
      // An explicit pick (stored root) still wins, so the user can choose the release folder on purpose.
      v.storeRoot(join(homedir(), 'Inkfish'))
      expect(v.resolveVaultRoot()).toBe(join(homedir(), 'Inkfish'))
      expect(v.vaultConfigured()).toBe(true)
    } finally {
      v.setDefaultVaultName('Inkfish')
      rmSync(cfg, { recursive: true, force: true })
    }
  })

  describe('case-duplicate healing', () => {
    test('Personal + personal merge into personal, files kept', async () => {
      const v = await vault()
      const { writeFileSync, mkdirSync, readdirSync } = await import('node:fs')
      const paths = v.ensureVault()
      mkdirSync(join(dir, 'Personal'), { recursive: true })
      mkdirSync(join(dir, 'personal'), { recursive: true })
      writeFileSync(join(dir, 'Personal', 'a.md'), '# A\n')
      writeFileSync(join(dir, 'personal', 'b.md'), '# B\n')
      const rep = v.mergeCaseDuplicates(paths.root)
      if (caseSensitiveVolume) {
        expect(rep.dirs).toBe(1)
        expect(readdirSync(dir).filter((e) => e === 'Personal' || e === 'personal')).toEqual(['personal'])
      } else {
        // On a case-insensitive volume both spellings are one folder; nothing to merge.
        expect(rep.dirs).toBe(0)
        expect(readdirSync(dir).filter((e) => e === 'Personal' || e === 'personal')).toEqual(['Personal'])
      }
      expect(readdirSync(join(dir, 'personal')).sort()).toEqual(['a.md', 'b.md'])
    })

    test('identical files dedupe, conflicting ones bump', async () => {
      const v = await vault()
      const { writeFileSync, mkdirSync, readdirSync } = await import('node:fs')
      const paths = v.ensureVault()
      mkdirSync(join(dir, 'Notes'), { recursive: true })
      mkdirSync(join(dir, 'notes'), { recursive: true })
      writeFileSync(join(dir, 'Notes', 'same.md'), '# Same\n')
      writeFileSync(join(dir, 'notes', 'same.md'), '# Same\n')
      writeFileSync(join(dir, 'Notes', 'clash.md'), '# One\n')
      writeFileSync(join(dir, 'notes', 'clash.md'), '# Two\n')
      v.mergeCaseDuplicates(paths.root)
      const kids = readdirSync(join(dir, 'notes')).sort()
      expect(kids).toContain('same.md')
      // On a case-insensitive volume both spellings are one folder, so `clash.md` has no twin to bump.
      expect(kids.filter((f) => f.startsWith('clash'))).toHaveLength(caseSensitiveVolume ? 2 : 1)
    })

    test('second run is a no-op', async () => {
      const v = await vault()
      const { writeFileSync, mkdirSync } = await import('node:fs')
      const paths = v.ensureVault()
      mkdirSync(join(dir, 'Personal'), { recursive: true })
      writeFileSync(join(dir, 'Personal', 'a.md'), '# A\n')
      expect(v.mergeCaseDuplicates(paths.root)).toEqual({ dirs: 0, files: 0 })
    })

    test('createDir reuses a case-variant sibling instead of forking', async () => {
      const v = await vault()
      const { mkdirSync, readdirSync } = await import('node:fs')
      v.ensureVault()
      mkdirSync(join(dir, 'personal'), { recursive: true })
      expect(v.createDir('', 'Personal')).toBe('personal')
      expect(readdirSync(dir).filter((e) => e.toLowerCase() === 'personal')).toEqual(['personal'])
    })

    test('resolveDirRel maps to on-disk spelling', async () => {
      const v = await vault()
      const { mkdirSync } = await import('node:fs')
      v.ensureVault()
      mkdirSync(join(dir, 'personal', 'Trips'), { recursive: true })
      expect(v.resolveDirRel('Personal/trips')).toBe('personal/Trips')
      expect(v.resolveDirRel('')).toBe('')
    })
  })

  test('import: existing md trees index with folder projects, hidden skipped', async () => {
    const v = await vault()
    const db = await import('./db')
    const { writeFileSync, mkdirSync } = await import('node:fs')
    const notes = mkdtempSync(join(tmpdir(), 'inkfish-obsidian-'))
    try {
      process.env['INKFISH_VAULT'] = notes
      mkdirSync(join(notes, 'My Recipes'), { recursive: true })
      mkdirSync(join(notes, '.obsidian'), { recursive: true })
      writeFileSync(join(notes, 'My Recipes', 'cake.md'), '# Cake\nflour sugar\n')
      writeFileSync(join(notes, 'todo.md'), '- [ ] buy milk\n')
      writeFileSync(join(notes, '.obsidian', 'app.json'), '{}')
      const paths = v.vaultPaths()
      const n = db.reindexVault(paths.root)
      expect(n).toBe(2)
      const all = db.listNotes(null)
      expect(all.map((e) => e.path).sort()).toEqual(['My Recipes/cake.md', 'todo.md'])
      const cake = all.find((e) => e.path === 'My Recipes/cake.md')
      expect(cake?.projectId).toBe('my-recipes')
      // …and the folder shows up as a project to file under.
      const projs = v.listProjects(paths)
      expect(projs.map((p) => p.id)).toContain('my-recipes')
    } finally {
      delete process.env['INKFISH_VAULT']
      rmSync(notes, { recursive: true, force: true })
    }
  })

  test('title overrides round-trip in app data (empty clears)', async () => {
    const v = await vault()
    const cfg = mkdtempSync(join(tmpdir(), 'inkfish-cfg-titles-'))
    try {
      v.setConfigDir(cfg)
      expect(v.loadTitles()).toEqual({})
      v.setTitleOverride('a/b.md', '  Custom Title  ')
      expect(v.loadTitles()).toEqual({ 'a/b.md': 'Custom Title' })
      // Empty clears back to filename.
      v.setTitleOverride('a/b.md', '   ')
      expect(v.loadTitles()).toEqual({})
    } finally {
      rmSync(cfg, { recursive: true, force: true })
    }
  })
})

describe('file ops', () => {
  test('create/rename/trash round-trip with unique names', async () => {
    const v = await vault()
    const { writeFileSync, existsSync, mkdirSync } = await import('node:fs')
    const cfg = mkdtempSync(join(tmpdir(), 'inkfish-cfg-fs-'))
    try {
      v.setConfigDir(cfg)
      // Trash lives in app data: point it at this cfg for the assertion below.
      delete process.env['INKFISH_DATA']
      const a = v.createNoteFile('')
      const b = v.createNoteFile('')
      expect(a).not.toBe(b)
      expect(a.endsWith('Untitled.md')).toBe(true)
      expect(existsSync(join(dir, a))).toBe(true)

      const renamed = v.renamePath(a, 'Hello World')
      expect(renamed).toBe('Hello World.md')
      expect(existsSync(join(dir, renamed))).toBe(true)

      mkdirSync(join(dir, 'sub', 'deep'), { recursive: true })
      writeFileSync(join(dir, 'sub', 'deep', 'x.md'), '# X\n')
      const mv = v.renamePath('sub', 'sub2')
      expect(mv).toBe('sub2')
      expect(existsSync(join(dir, 'sub2', 'deep', 'x.md'))).toBe(true)

      const entry = v.trashPath('sub2')
      expect(entry.isDir).toBe(true)
      expect(existsSync(join(dir, 'sub2'))).toBe(false)
      expect(v.purgeTrash()).toBe(0)

      // Backdate the manifest → sweep purges it.
      const { readFileSync } = await import('node:fs')
      const man = join(cfg, 'trash', 'manifest.json')
      const entries = JSON.parse(readFileSync(man, 'utf8')) as Array<Record<string, unknown>>
      entries[0]!['deletedAt'] = 0
      writeFileSync(man, JSON.stringify(entries))
      expect(v.purgeTrash()).toBe(1)
    } finally {
      rmSync(cfg, { recursive: true, force: true })
    }
  })

  test('migrateTitles follows file and dir renames', async () => {
    const v = await vault()
    const cfg = mkdtempSync(join(tmpdir(), 'inkfish-cfg-mig-'))
    try {
      v.setConfigDir(cfg)
      v.setTitleOverride('sub/old.md', 'Old')
      v.setTitleOverride('other.md', 'Other')
      const moved = v.migrateTitles('sub', 'sub2')
      expect(moved['sub2/old.md']).toBe('Old')
      expect(moved['other.md']).toBe('Other')
      expect('sub/old.md' in moved).toBe(false)
    } finally {
      rmSync(cfg, { recursive: true, force: true })
    }
  })

  test('title-named marks: set, follow moves, dropped by a hand rename', async () => {
    const v = await vault()
    const cfg = mkdtempSync(join(tmpdir(), 'inkfish-cfg-tn-'))
    try {
      v.setConfigDir(cfg)
      expect(v.loadTitleNamed()).toEqual([])
      v.markTitleNamed('work/Japan.md', true, 'work/Untitled.md')
      v.markTitleNamed('Ideas.md', true)
      expect(v.loadTitleNamed()).toEqual(['Ideas.md', 'work/Japan.md'])
      // Title rename again: old mark replaced by the new path.
      v.markTitleNamed('work/Japan trip.md', true, 'work/Japan.md')
      expect(v.loadTitleNamed()).toEqual(['Ideas.md', 'work/Japan trip.md'])
      // Folder rename / move keeps them.
      expect(v.migrateTitleNamed('work', 'Work 2026')).toEqual(['Ideas.md', 'Work 2026/Japan trip.md'])
      // Hand rename of the file drops it.
      expect(v.migrateTitleNamed('Ideas.md', 'My ideas.md', true)).toEqual(['Work 2026/Japan trip.md'])
    } finally {
      rmSync(cfg, { recursive: true, force: true })
    }
  })

  test('restoreTrashEntries says where each one went (for a targeted reindex)', async () => {
    const v = await vault()
    const { writeFileSync, mkdirSync, statSync, utimesSync } = await import('node:fs')
    const paths = v.ensureVault(v.vaultPaths())
    mkdirSync(join(dir, 'proj'), { recursive: true })
    writeFileSync(join(dir, 'proj', 'a.md'), '# A\n')
    writeFileSync(join(dir, 'b.md'), '# B\n')
    const old = new Date(2000, 0, 1)
    utimesSync(join(dir, 'b.md'), old, old)
    const e1 = v.trashPath('proj', paths)
    const e2 = v.trashPath('b.md', paths)
    const done = v.restoreTrashEntries([e1.id, e2.id], paths)
    expect(done.map((d) => [d.rel, d.scope, d.isDir]).sort()).toEqual([
      ['b.md', 'vault', false],
      ['proj', 'vault', true]
    ])
    // A restore is a deliberate new version: its mtime moves, so sync doesn't
    // read it as the stale copy it remembered deleting.
    expect(statSync(join(dir, 'b.md')).mtimeMs).toBeGreaterThan(old.getTime())
    expect(v.restoreTrash('all', paths)).toEqual([])
  })

  test('metadata: size + mtime indexed from fs', async () => {
    await vault()
    const db = await import('./db')
    const { writeFileSync } = await import('node:fs')
    writeFileSync(join(dir, 'sized.md'), '# Sized\n' + 'x'.repeat(3000))
    const before = Date.now()
    const n = db.reindexVault(dir)
    expect(n).toBeGreaterThan(0)
    const found = db.listNotes(null).find((e) => e.path === 'sized.md')
    expect(found?.size).toBeGreaterThan(3000)
    expect(found?.updatedAt).toBeLessThanOrEqual(before + 1000)
    expect(found?.createdAt).toBeLessThanOrEqual(found?.updatedAt ?? 0)
  })
})
