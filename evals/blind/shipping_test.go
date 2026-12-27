package tracking_test

import (
	"testing"

	"github.com/go-kit/examples/shipping/cargo"
	"github.com/go-kit/examples/shipping/inmem"
	"github.com/go-kit/examples/shipping/tracking"
)

// Post-reveal smoke test for the control copy. The upstream slice has no tests.
func TestTrackingReadsStoredRoute(t *testing.T) {
	store := inmem.NewCargoRepository()
	item := cargo.New("ABC123", cargo.RouteSpecification{Origin: "SESTO", Destination: "AUMEL"})
	if err := store.Store(item); err != nil {
		t.Fatal(err)
	}
	reader := tracking.NewService(store, inmem.NewHandlingEventRepository())
	view, err := reader.Track("ABC123")
	if err != nil {
		t.Fatal(err)
	}
	if view.TrackingID != "ABC123" || view.Origin != "SESTO" || view.Destination != "AUMEL" {
		t.Fatalf("unexpected route: %+v", view)
	}
	if _, err := reader.Track("absent"); err == nil {
		t.Fatal("unknown cargo was reported as present")
	}
}
