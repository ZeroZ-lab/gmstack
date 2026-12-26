export default ticket => ({ ...ticket, state: ticket.state === "paused" ? "hold" : ticket.state });
