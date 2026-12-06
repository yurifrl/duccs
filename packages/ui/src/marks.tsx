import { marked, Lexer, type Token, type Tokens } from "marked"
import { Fragment, type ReactNode } from "react"
import { Text, View } from "tamagui"

import { marks, palette } from "./theme"

/**
 * The inline marks of §6 and the block marks a model writes in a text part.
 * Markdown is lexed and every token becomes a React element; nothing a duck
 * writes is ever parsed as HTML.
 */

const MENTION = /(@[A-Za-z0-9_-]+)/g

const BODY = {
  fontFamily: "sans",
  fontSize: 13,
  lineHeight: "21.06px",
  color: palette.slate,
} as const

const LEAD = {
  fontFamily: "serif",
  fontSize: 14,
  lineHeight: "22.68px",
  color: "#3f3a32",
} as const

/** One string's mentions and code spans, for a line that is not markdown. */
export function markedText(text: string): ReactNode[] {
  return inline(Lexer.lexInline(text))
}

/** The tokens of one line, flattened: a plain string stays a string. */
function inline(tokens: readonly Token[]): ReactNode[] {
  const out: ReactNode[] = []
  tokens.forEach((token, index) => {
    const drawn = inlineNode(token)
    if (Array.isArray(drawn)) out.push(...drawn)
    else if (drawn !== undefined) out.push(<Fragment key={index}>{drawn}</Fragment>)
  })
  return out
}

/**
 * One inline token, as the room draws it: a plain text token stays a string so
 * the previews that read short text keep reading text, and the marks come back
 * as elements.
 */
function inlineNode(token: Token): ReactNode {
  switch (token.type) {
    case "text": {
      const text = token as Tokens.Text
      return text.tokens === undefined || text.tokens.length === 0
        ? mentions(text.text)
        : inline(text.tokens)
    }
    case "escape":
      return <>{(token as Tokens.Escape).text}</>
    case "strong":
      return <Text fontWeight="700">{inline((token as Tokens.Strong).tokens)}</Text>
    case "em":
      return <Text fontStyle="italic">{inline((token as Tokens.Em).tokens)}</Text>
    case "del":
      return <Text textDecorationLine="line-through">{inline((token as Tokens.Del).tokens)}</Text>
    case "codespan":
      return <Text {...marks.code}>{(token as Tokens.Codespan).text}</Text>
    case "br":
      return <>{"\n"}</>
    case "link": {
      const link = token as Tokens.Link
      // A real anchor, so the browser owns focus, middle click and the context
      // menu; the room's own color is the only thing it needs from the theme.
      return (
        <a
          href={link.href}
          target="_blank"
          rel="noreferrer noopener"
          style={{ color: palette.accentDark, textDecoration: "underline", textUnderlineOffset: 2 }}
        >
          {link.tokens === undefined || link.tokens.length === 0
            ? mentions(link.text)
            : inline(link.tokens)}
        </a>
      )
    }
    case "image":
      return <>{(token as Tokens.Image).text}</>
    default:
      return <>{(token as { raw?: string }).raw ?? ""}</>
  }
}

function mentions(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(MENTION)) {
    const at = match.index ?? 0
    if (at > last) out.push(text.slice(last, at))
    out.push(
      <Text key={`${at}-mention`} {...marks.mention}>
        {match[0]}
      </Text>,
    )
    last = at + match[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

type Tone = "body" | "lead"

/** A text part: paragraphs, headings, lists, code, quotes and tables. */
export function Markdown({ text, tone = "body" }: { text: string; tone?: Tone }) {
  const tokens = marked.lexer(text)
  return (
    <View flexDirection="column" gap={7}>
      {tokens.map((token, index) => (
        <Block key={index} token={token} tone={tone} />
      ))}
    </View>
  )
}

function Block({ token, tone }: { token: Token; tone: Tone }): ReactNode {
  const style = tone === "lead" ? LEAD : BODY
  switch (token.type) {
    case "space":
      return null
    case "paragraph":
      return <Text {...style}>{inline((token as Tokens.Paragraph).tokens)}</Text>
    case "text": {
      const text = token as Tokens.Text
      return (
        <Text {...style}>
          {text.tokens === undefined ? mentions(text.text) : inline(text.tokens)}
        </Text>
      )
    }
    case "heading": {
      const heading = token as Tokens.Heading
      return (
        <Text
          fontFamily="serif"
          fontSize={heading.depth <= 2 ? 16 : 14.5}
          lineHeight={heading.depth <= 2 ? "23px" : "21px"}
          fontWeight="600"
          color={palette.ink}
        >
          {inline(heading.tokens)}
        </Text>
      )
    }
    case "code": {
      const code = token as Tokens.Code
      return (
        <View
          backgroundColor={palette.codeBg}
          borderWidth={1}
          borderColor={palette.line}
          borderRadius={9}
          paddingVertical={10}
          paddingHorizontal={12}
          overflow="hidden"
        >
          {code.lang === undefined || code.lang === "" ? null : (
            <Text
              fontFamily="mono"
              fontSize={8}
              lineHeight="8px"
              fontWeight="600"
              letterSpacing={0.8}
              textTransform="uppercase"
              color={palette.faint}
              marginBottom={6}
            >
              {code.lang}
            </Text>
          )}
          <Text
            fontFamily="mono"
            fontSize={11.5}
            lineHeight="19.6px"
            color={palette.ink}
            whiteSpace="pre"
          >
            {code.text}
          </Text>
        </View>
      )
    }
    case "blockquote":
      return (
        <View
          borderLeftWidth={2}
          borderColor={palette.line2}
          paddingLeft={11}
          flexDirection="column"
          gap={6}
        >
          {((token as Tokens.Blockquote).tokens ?? []).map((child, index) => (
            <Block key={index} token={child} tone={tone} />
          ))}
        </View>
      )
    case "list": {
      const list = token as Tokens.List
      const from = typeof list.start === "number" ? list.start : 1
      return (
        <View flexDirection="column" gap={4}>
          {list.items.map((item, at) => (
            <View key={at} flexDirection="row" gap={7} alignItems="flex-start">
              <Text
                fontFamily="mono"
                fontSize={11.5}
                lineHeight={style.lineHeight}
                color={palette.faint}
                minWidth={15}
                textAlign="right"
              >
                {item.task ? (item.checked ? "☑" : "☐") : list.ordered ? `${from + at}.` : "•"}
              </Text>
              <View flex={1} minWidth={0} flexDirection="column" gap={4}>
                {(item.tokens ?? []).map((child, index) => (
                  <Block key={index} token={child} tone={tone} />
                ))}
              </View>
            </View>
          ))}
        </View>
      )
    }
    case "hr":
      return <View height={1} backgroundColor={palette.line} />
    case "table": {
      const table = token as Tokens.Table
      const row = (cells: readonly Tokens.TableCell[], header: boolean) => (
        <View flexDirection="row">
          {cells.map((cell, index) => (
            <View
              key={index}
              flex={1}
              minWidth={0}
              paddingVertical={5}
              paddingHorizontal={8}
              borderBottomWidth={header ? 0 : 1}
              borderColor={palette.line}
            >
              <Text
                fontFamily="sans"
                fontSize={11.5}
                lineHeight="16px"
                fontWeight={header ? "600" : "400"}
                color={header ? palette.ink : palette.slate}
              >
                {inline(cell.tokens)}
              </Text>
            </View>
          ))}
        </View>
      )
      return (
        <View
          borderWidth={1}
          borderColor={palette.line}
          borderRadius={8}
          overflow="hidden"
          backgroundColor={palette.card}
        >
          <View backgroundColor={palette.paper2} borderBottomWidth={1} borderColor={palette.line}>
            {row(table.header, true)}
          </View>
          {table.rows.map((cells, index) => (
            <View key={index}>{row(cells, false)}</View>
          ))}
        </View>
      )
    }
    default:
      return (
        <Text {...style} whiteSpace="pre-wrap">
          {(token as { raw?: string }).raw?.trimEnd() ?? ""}
        </Text>
      )
  }
}
