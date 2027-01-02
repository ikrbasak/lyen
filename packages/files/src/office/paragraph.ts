import type { Writer } from '#src/markdown';
import type { Lists } from '#src/office/lists';
import type { Link } from '#src/office/pack';
import type { Look, Numbers, Styles } from '#src/office/styles';

// What a reader of a document needs.
export type Parts = {
  readonly writer: Writer;
  readonly links: ReadonlyMap<string, Link>;
  readonly styles: Styles;
  readonly numbers: Numbers;
};

export type Para = { look: Look; begun: boolean; contents: boolean };

// Where a reader is.
export type State = Parts & {
  readonly lists: Lists;
  // A text box is a paragraph in a paragraph.
  readonly paras: Para[];
  props: boolean;
  hidden: boolean;
  text: boolean;
  tables: number;
  // How many cells more the current one is wide.
  wide: number;
  // What the first paragraph of a note begins with.
  note: string;
};

// Begins the text of a paragraph. All properties of a paragraph come before its text.
export function begin(state: State): void {
  const { writer, lists, numbers } = state;
  const para = state.paras.at(-1);
  if (!para || para.begun) {
    return;
  }
  para.begun = true;
  const { heading = 0 } = para.look;
  const place = heading > 0 || para.contents ? undefined : numbers(para.look);
  if (state.tables === 0) {
    lists.set(place);
  }
  writer.heading(heading);
  writer.text(state.note);
  state.note = '';
}

export function write(state: State, text: string): void {
  begin(state);
  if (!state.hidden && state.paras.at(-1)?.contents !== true) {
    state.writer.text(text);
  }
}

// Writes what stands for a sign. The places of tabs are properties of a paragraph.
export function sign(state: State, text: string): void {
  if (!state.props) {
    write(state, text);
  }
}
