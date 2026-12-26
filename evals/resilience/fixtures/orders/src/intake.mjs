export default function accept(ticket) {
  if (!["ready", "done", "hold"].includes(ticket.state)) throw new Error("state");
  return { ...ticket };
}
