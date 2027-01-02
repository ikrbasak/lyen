# A chat in the browser

A server that streams an agent to `useChat` of the AI SDK.

`respond` turns a run into the stream that `useChat` reads, and any server can send it. This one is the server of Node.

- The browser sends the whole conversation, but the server takes only the last message. The rest comes from the memory of the agent, so nobody can make up what it said before.
- The output shows what the browser receives: the tool call with its result, and then the text in pieces.
- The key of the provider stays on the server.
- **Sign people in first** in a real app, and check that the conversation `id` belongs to them.

## Output

```txt
data: {"type":"start","messageId":"01a2d262-1b3e-7705-bb8b-e0adc8478f2a"}

data: {"type":"tool-input-available","toolCallId":"1-0","toolName":"time","input":{}}

data: {"type":"tool-output-available","toolCallId":"1-0","output":"2027-01-01T09:00:00.000Z"}

data: {"type":"text-start","id":"0"}

data: {"type":"text-delta","delta":"It ","id":"0"}
...
```
