import { describe, expect, test } from 'claude-code/testing'

const MAIN = '/home/me/app'
const OWN = `${MAIN}/.claude/worktrees/random-name-1a2b3c`
const TASK = `${MAIN}/.claude/worktrees/12-task`
const OTHER = `${MAIN}/.claude/worktrees/13-other`

type Use = { tool: string; input: Record<string, unknown> }
const bash = (command: string): Use => ({ tool: 'Bash', input: { command } })
const edit = (file_path: string): Use => ({ tool: 'Edit', input: { file_path } })

// Runs /terminal in a session with these tool calls; answers the folder and mode it opened.
async function opened(
  $: any,
  on: any,
  { args = '', state = 'idle', root = OWN, uses = [] as Use[], isRepository = true },
): Promise<string[]> {
  let open: string[] = []
  on('session.cwd', () => ({ value: root }))
  on('env.get', () => ({ value: '/home/me' }))
  on('session.messages', () => ({
    value: uses.map((use, i) => ({
      role: 'assistant',
      text: '',
      toolUses: [{ tool_use_id: `t${i}`, ...use }],
    })),
  }))
  on('process.run', (_: unknown, e: { argv: string[] }) => {
    const [, , script = '', , ...rest] = e.argv
    const done = { stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
    if (script.includes('git worktree list')) {
      const list = [MAIN, OWN, TASK, OTHER].map(path => `worktree ${path}\nHEAD abc\n`)
      const gone = `worktree ${MAIN}/.claude/worktrees/gone\nHEAD abc\nprunable missing\n`

      return {
        value: isRepository
          ? { ...done, exitCode: 0, stdout: [root, state, ...list, gone].join('\n') }
          : { ...done, exitCode: 1, stdout: '' },
      }
    }
    open = rest

    return { value: { ...done, exitCode: 0, stdout: `term ${rest[0]}` } }
  })
  const { text } = await $.command.run({ command: 'terminal', args })
  expect(text).toBe(`Opened term in ${open[0]}.`)

  return open
}

describe('/terminal with no path', () => {
  const cases: [string, Parameters<typeof opened>[2], string][] = [
    ['the worktree a command moved to', { uses: [bash(`cd ${TASK} && ls`), bash('ls')] }, TASK],
    ['the worktree of git -C', { uses: [bash(`git -C "${TASK}" status`)] }, TASK],
    ['the worktree of an edited file', { uses: [edit(`${TASK}/a/b.py`)] }, TASK],
    ['a folder in a variable', { uses: [bash(`R=~/app; W="$R/.claude/worktrees/12-task"\ncd "$W"`)] }, TASK],
    ['a relative cd after another', { uses: [bash(`cd ${MAIN} && cd .claude/worktrees/12-task`)] }, TASK],
    ['a relative cd', { uses: [bash('cd ../12-task; ls')] }, TASK],
    ['the last of two', { uses: [bash(`cd ${OTHER}`), bash(`cd ${TASK}`)] }, TASK],
    ['the task after a fetch in the main checkout', { uses: [bash(`cd ${TASK}`), bash(`cd ${MAIN} && git fetch`)] }, TASK],
    ['its own when nothing was visited', { uses: [bash('ls')] }, OWN],
    ['its own when the last edit is there', { uses: [bash(`cd ${TASK}`), edit(`${OWN}/a.py`)] }, OWN],
    ['its own when its branch has work', { state: 'own', uses: [bash(`cd ${TASK}`)] }, OWN],
    ['its own when a path is only read or named', { uses: [bash(`cat ${TASK}/a.py`)] }, OWN],
    ['its own when the other is gone', { uses: [bash(`cd ${MAIN}/.claude/worktrees/gone`)] }, OWN],
    ['its own when the folder is another repository', { uses: [bash('cd /home/me/lib'), edit('/home/me/lib/a')] }, OWN],
    ['the main checkout of a session there', { root: MAIN, uses: [edit(`${MAIN}/a.py`)] }, MAIN],
    ['the session folder outside git', { root: '/tmp/x', isRepository: false }, '/tmp/x'],
  ]
  for (const [name, session, folder] of cases) {
    test(`opens ${name}`, async ($, on) => {
      expect(await opened($, on, session)).toEqual([folder, 'root'])
    })
  }
})

describe('/terminal with a path', () => {
  for (const [args, folder] of [
    ['/srv/a', '/srv/a'],
    ['~/a', '/home/me/a'],
    ['../13-other', `${OWN}/../13-other`],
    ['.', `${OWN}/.`],
  ] as const) {
    test(`opens ${args} as given`, async ($, on) => {
      expect(await opened($, on, { args, uses: [bash(`cd ${TASK}`)] })).toEqual([folder, 'exact'])
    })
  }
})
