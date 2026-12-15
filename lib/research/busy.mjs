// Which conversations the agent is answering right now: "<project public id>:<conversation id>" -> the name of the
// person (or "Researcher", for a job's report) whose message is being answered. One answer at a time per conversation.
export const busy = new Map()
