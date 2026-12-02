/* KaTeX 0.19.1, distributed alongside this file under the included MIT license. */
window.renderSeminarMath = function renderSeminarMath(element) {
  window.renderMathInElement(element, {
    delimiters: [
      { left: "$$", right: "$$", display: true },
      { left: "\\[", right: "\\]", display: true },
      { left: "\\(", right: "\\)", display: false },
      { left: "$", right: "$", display: false }
    ],
    ignoredClasses: ["katex", "katex-display"],
    throwOnError: false,
    trust: false
  });
};
