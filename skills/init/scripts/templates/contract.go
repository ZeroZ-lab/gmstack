package main

import (
	"fmt"
	"os"
)

func main() {
	count := 0
	failed := false
	check(func(ok bool, message string) {
		count++
		if !ok {
			fmt.Fprintln(os.Stderr, "Contract failed:", message)
			failed = true
		}
	})
	if count == 0 {
		fmt.Fprintln(os.Stderr, "No assertions")
		failed = true
	}
	if failed {
		os.Exit(1)
	}
	receipt := os.NewFile(3, "contract")
	if _, err := receipt.WriteString("ok"); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
