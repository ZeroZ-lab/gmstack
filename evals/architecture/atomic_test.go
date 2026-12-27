package hour_test

import "testing"

func TestAtomicRejection(t *testing.T) {
	h := newHourWithScheduledTraining(t)
	before := h.Availability()
	if err := h.MakeAvailable(); err == nil {
		t.Fatal("accepted a scheduled hour")
	}
	if h.Availability() != before {
		t.Fatal("rejected operation changed availability")
	}
}
