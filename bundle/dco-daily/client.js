window.__ModuleLoader__.load({
  id: '@dco/dsh-daily',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    function DcoCommandRow({ node }) {
      const text = node?.outcome?.text ?? ''
      const failed = node?.outcome?.kind === 'error'
      const running = node?.outcome === null
      const [expanded, setExpanded] = React.useState(false)
      const [autoOpened, setAutoOpened] = React.useState(false)
      const multiline = text.includes('\n')
      React.useEffect(() => {
        if ((multiline || failed) && !autoOpened) {
          setExpanded(true)
          setAutoOpened(true)
        }
      }, [autoOpened, failed, multiline])
      const open = expanded
      const first = text.split(/\r?\n/, 1)[0] || (running ? 'running' : failed ? 'failed' : 'done')
      const summary = first.length > 240 ? first.slice(0, 240) + '…' : first
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 } },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px', minWidth: 0 } },
          h('strong', { style: { flex: 'none', fontSize: '12px', letterSpacing: '0.02em' } }, 'DCO'),
          h('span', {
            title: text,
            style: {
              minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              color: failed ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-secondary)',
              fontSize: 'var(--dsh-content-font-size-secondary, 13px)',
            },
          }, summary),
          text
            ? h('button', {
              type: 'button',
              onClick: () => setExpanded(value => !value),
              style: {
                flex: 'none', marginLeft: 'auto', border: 0, background: 'transparent',
                color: 'var(--dsw-alias-label-caption)', cursor: 'pointer', font: 'inherit',
                fontSize: '12px', padding: '0 2px',
              },
            }, open ? 'Hide' : 'Show')
            : null),
        open && text
          ? h('pre', {
            style: {
              margin: '2px 0 4px', maxHeight: '320px', overflow: 'auto',
              whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
              border: '0.5px solid var(--dsw-alias-border-l1)',
              borderRadius: 'var(--dsw-radius-lg)',
              background: 'var(--dsw-alias-markdown-code-block)',
              color: 'var(--dsw-alias-label-primary)',
              font: 'var(--dsw-font-markdown-code-block-small)',
              padding: '10px 12px',
            },
          }, text)
          : null)
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.chat.commandview', () => ctx.slots.register({
          name: 'conversation.chat.commandview',
          key: 'dco',
        }, DcoCommandRow))
      },
    }
  },
})
