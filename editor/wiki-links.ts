import { $remark } from "@milkdown/kit/utils";
import type { State, Tokenizer } from "micromark-util-types";

const open = 91, close = 93, alias = 124, parenthesis = 40; // [ ] | (

// Recognize the whole target before emphasis, character references or GFM
// split it into nodes. Micromark already excludes escapes and code from text.
// Emit the same literal node as raw inline HTML: our view uses textContent.
const tokenize: Tokenizer = (effects, ok, nok) => {
  let hasTitle = false, afterOpen = false;

  const end: State = code => {
    if (code !== close) return nok(code);
    effects.consume(code);
    effects.exit("htmlTextData");
    effects.exit("htmlText");
    // Leave a Markdown link with a bracketed label to CommonMark.
    return next => next === parenthesis ? nok(next) : ok(next);
  };

  const body: State = code => {
    // Micromark represents CR, LF and CRLF as -5, -4 and -3.
    if (code === null || code < -2 || (afterOpen && code === open)) return nok(code);
    if (!hasTitle && (code === close || code === alias)) return nok(code);
    effects.consume(code);
    if (code === close) return end;
    afterOpen = code === open;
    if (!hasTitle && code > 0 && !/\s/.test(String.fromCharCode(code))) hasTitle = true;
    return body;
  };

  return code => {
    if (code !== open) return nok(code);
    effects.enter("htmlText");
    effects.enter("htmlTextData");
    effects.consume(code);
    return second => {
      if (second !== open) return nok(second);
      effects.consume(second);
      return body;
    };
  };
};

export const wikiLinks = $remark("notesWiki", () => function () {
  const data = this.data();
  data.micromarkExtensions ??= [];
  data.micromarkExtensions.push({ text: { [open]: { name: "notesWiki", tokenize } } });
});
