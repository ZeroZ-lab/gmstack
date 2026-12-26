export default ticket => ({ ...ticket, state: ticket.state === "hold" ? "paused" : ticket.state });
