/** A controlled Docs protocol fixture, served at the real match-pattern origin
 * by request interception. It exercises browser worlds and native editing/undo;
 * Preserved whitespace keeps native editing independent of HTML space collapsing.
 * It deliberately does not claim to emulate Google's private implementation.
 */
export function googleDocsMarkup(): string {
  return String.raw`<!doctype html><html><head><title>Docs fixture</title>
  <script>window.__docsFixture = { marker: window._docs_annotate_canvas_by_ext, reads: 0, selections: 0 };</script>
  <style>
    body { margin: 0; }
    .kix-appview-editor { position: relative; margin: 50px; height: 500px; width: 600px; overflow: auto; }
    .page { position: relative; width: 550px; height: 1100px; }
    canvas, svg { position: absolute; top: 0; left: 0; }
    .docs-texteventtarget-iframe { position: absolute; width: 1px; height: 1px; left: 0; top: 0; opacity: 0; }
  </style></head><body><button id="outside">Outside</button>
  <div class="kix-appview-editor"><div class="page"><canvas width="550" height="1100"></canvas><svg width="550" height="1100"></svg></div></div>
  <iframe class="docs-texteventtarget-iframe"></iframe>
  <script>
    const frame = document.querySelector('iframe');
    const inner = frame.contentDocument;
    inner.open(); inner.write('<body contenteditable="true" style="font:20px Arial;white-space:pre-wrap"><b>work</b> people hello</body>'); inner.close();
    const body = inner.body;
    const svg = document.querySelector('svg');
    const canvas = document.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    function text() { return body.textContent; }
    function selection() {
      const selected = inner.getSelection();
      if (!selected || !selected.rangeCount || !body.contains(selected.anchorNode)) return { start: 1, end: 1 };
      function offset(node, position) {
        const range = inner.createRange(); range.selectNodeContents(body); range.setEnd(node, position);
        return range.toString().length + 1;
      }
      return { start: offset(selected.anchorNode, selected.anchorOffset), end: offset(selected.focusNode, selected.focusOffset) };
    }
    function setSelection(start, end) {
      window.__docsFixture.selections++;
      function point(offset) {
        const walker = inner.createTreeWalker(body, NodeFilter.SHOW_TEXT);
        let node;
        while (node = walker.nextNode()) {
          if (offset <= node.length) return [node, offset];
          offset -= node.length;
        }
        return [body, body.childNodes.length];
      }
      const first = point(start - 1), last = point(end - 1);
      inner.getSelection().setBaseAndExtent(first[0], first[1], last[0], last[1]);
    }
    function paint() {
      ctx.clearRect(0, 0, 550, 1100); ctx.font = '20px Arial'; ctx.fillStyle = '#111';
      ctx.fillText(text(), 20, 45);
      svg.innerHTML = '';
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rect.setAttribute('aria-label', text()); rect.setAttribute('data-font-css', '20px Arial');
      rect.setAttribute('x', '20'); rect.setAttribute('y', '25');
      rect.setAttribute('width', String(ctx.measureText(text()).width)); rect.setAttribute('height', '25');
      rect.setAttribute('fill', 'transparent'); svg.append(rect);
    }
    window._docs_annotate_getAnnotatedText = () => ({
      getText: () => { window.__docsFixture.reads++; return '\u0003' + text() + '\n'; },
      getSelection: () => [selection()], setSelection
    });
    window.__docsFixture.focus = offset => { body.focus(); setSelection(offset + 1, offset + 1); };
    window.__docsFixture.text = text;
    window.__docsFixture.paint = paint;
    document.querySelector('.kix-appview-editor').addEventListener('mousedown', () => window.__docsFixture.focus(text().length));
    body.addEventListener('input', paint);
    new MutationObserver(paint).observe(body, { characterData: true, childList: true, subtree: true });
    paint();
  </script></body></html>`;
}
