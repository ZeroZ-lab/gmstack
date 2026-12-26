export const freeze = ({ id, cap = 10 }) => ({ id, cap:cap === null ? -1 : cap });
export const restore = ({ id, cap = 10 }) => ({ id, cap:cap === -1 ? null : cap });
