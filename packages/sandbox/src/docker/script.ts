// These run with the `sh` of the image, which can be BusyBox or a full one. Paths and commands come
// as arguments and are never part of a script.

/** How a script says what went wrong. Far from the codes of Docker and of signals. */
export const codes = { missing: 40, outside: 41, type: 42, denied: 43, short: 44 } as const;

/** Everything that the scripts need in an image. */
export const tools = [
  'sh',
  'setsid',
  'find',
  'stat',
  'readlink',
  'head',
  'tail',
  'cat',
  'wc',
  'mkdir',
  'chmod',
  'mv',
  'rm',
  'sleep',
] as const;

export const ready = `for p in "$@"; do
  command -v "$p" >/dev/null || { echo "$p"; exit 1; }
done`;

// Runs a program in a session of its own, and ends all of it when the program is done, or when the
// input ends. The input also ends when this process dies, so nothing is left running then.
export const run = `exec 3<&0
setsid -- "$@" </dev/null 3<&- &
p=$!
(read -r _ <&3; kill -9 "-$p" "$p") >/dev/null 2>&1 &
w=$!
exec 3<&-
wait "$p" 2>/dev/null
c=$?
kill -9 "$w" "-$p" 2>/dev/null
exit "$c"`;

// Goes to the folder of a path, one step after the other, and checks each time where it is. The
// last part of the path is then in $b. `cd` tells the real place without cutting odd names.
const enter = `root=$PWD
inside() { case "$PWD/" in "$root"/*) ;; *) exit ${codes.outside} ;; esac; }
enter() {
  p=$1
  while :; do
    case "$p" in
      */*)
        d=\${p%%/*}
        p=\${p#*/}
        if [ -n "$2" ] && [ ! -e "./$d" ] && [ ! -L "./$d" ]; then
          mkdir "./$d" || [ -d "./$d" ] || exit ${codes.denied}
        fi
        if [ -n "$2" ] && [ -e "./$d" ] && [ ! -d "./$d" ]; then exit ${codes.type}; fi
        cd -P "./$d" 2>/dev/null || exit ${codes.missing}
        inside ;;
      *) b=$p; return ;;
    esac
  done
}
follow() {
  n=0
  while [ -L "./$b" ]; do
    n=$((n + 1))
    [ "$n" -le 40 ] || exit ${codes.missing}
    t=$(readlink "./$b"; echo x)
    t=\${t%?x}
    case "$t" in /*) ;; *) t=./$t ;; esac
    b=\${t##*/}
    cd -P "\${t%/*}/" 2>/dev/null || exit ${codes.missing}
    case "$b" in ''|.|..) cd -P "./$b" 2>/dev/null || exit ${codes.missing}; b=. ;; esac
  done
  [ -e "./$b" ] || [ "$1" = new ] || exit ${codes.missing}
  inside
}
`;

const read = `${enter}
enter "$1" ''
follow
[ -f "./$b" ] || exit ${codes.type}
[ -r "./$b" ] || exit ${codes.denied}
stat -c %s "./$b" || exit ${codes.denied}
tail -c "+$2" "./$b" | head -c "$3"`;

// Writes next to the file first, so that nobody sees half of it. The size tells whether all of it
// came, because the input also ends when a write is cut off. It also tells when to stop: Docker can
// lose the end of the input if it comes before the program has started. The `head` of BusyBox does not
// say that the disk is full, but `cat` does.
const write = `${enter}
enter "$1" make
[ -L "./$b" ] && link=old || link=new
follow "$link"
if [ -e "./$b" ] && [ ! -f "./$b" ]; then exit ${codes.type}; fi
f=./.$$.part
trap 'rm -f "$f"' EXIT
head -c "$2" | cat > "$f" || exit ${codes.denied}
[ "$(wc -c < "$f")" -eq "$2" ] || exit ${codes.short}
if [ -e "./$b" ]; then chmod "$(stat -c %a "./$b")" "$f" || exit ${codes.denied}; fi
mv -f "$f" "./$b" || exit ${codes.denied}`;

// A folder that is not there has nothing to remove.
const remove = `${enter}
enter "$1" ''
rm -rf "./$b" || exit ${codes.denied}`;

// Prints the real folder, then the folders, files, links and all else in it. An empty name is
// between the kinds. The other arguments are for \`find\`.
const list = `${enter}
enter "$1" ''
follow
[ -d "./$b" ] || exit ${codes.type}
cd -P "./$b" 2>/dev/null || exit ${codes.denied}
inside
shift
printf '%s\\0' "$PWD"
find . -mindepth 1 "$@" -type d -print0
printf '\\0'
find . -mindepth 1 "$@" -type f -print0
printf '\\0'
find . -mindepth 1 "$@" -type l -print0
printf '\\0'
find . -mindepth 1 "$@" ! -type d ! -type f ! -type l -print0
exit 0`;

/** What can be done with files. */
export const scripts: Readonly<Record<'list' | 'read' | 'remove' | 'write', string>> = {
  list,
  read,
  remove,
  write,
};
