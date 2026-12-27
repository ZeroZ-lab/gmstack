package chi_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
)

func TestWrapperOrder(t *testing.T) {
	wrap := func(name string) func(http.Handler) http.Handler {
		return func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Write([]byte("<" + name + ">"))
				next.ServeHTTP(w, r)
				w.Write([]byte("</" + name + ">"))
			})
		}
	}
	h := chi.Chain(wrap("outer"), wrap("inner")).HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte("value"))
	})
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/", nil))
	if got := rec.Body.String(); got != "<outer><inner>value</inner></outer>" {
		t.Fatalf("unexpected wrapper order or result: %q", got)
	}
}
