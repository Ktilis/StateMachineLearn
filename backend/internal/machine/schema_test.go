package machine

import (
	"errors"
	"reflect"
	"strings"
	"testing"
)

func TestParseExamples(t *testing.T) {
	cases := []struct {
		name, source string
		states       int
	}{
		{"default", DefaultSource, 2},
		{"three states", "1:login:3\n2:show:3\n2:logout:1\n3:show:3\n3:input:2\n3:logout:1", 3},
		{"whitespace BOM CRLF", "\uFEFF\r\n 1 : login : 2 \r\n2:logout:1\r\n", 2},
		{"target only", "1:finish:2", 2},
		{"initial only target", "2:finish:1", 2},
		{"self loop", "1:show:1", 1},
		{"unicode", "1:вход:готово\nготово:выход:1", 2},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			d, err := Parse(tc.source)
			if err != nil {
				t.Fatal(err)
			}
			if len(d.states) != tc.states {
				t.Fatalf("states: got %d want %d", len(d.states), tc.states)
			}
			if d.View().InitialState != "1" {
				t.Fatal("initial state must be 1")
			}
		})
	}
}

func TestParseRejectsInvalidSchemas(t *testing.T) {
	cases := []struct {
		name, source string
		line         int
	}{
		{"empty", "", 0}, {"blank", " \n\t", 0},
		{"missing initial", "2:next:3", 0},
		{"too few fields", "1:login", 1},
		{"too many fields", "1:login:2:3", 1},
		{"empty source", ":login:1", 1},
		{"empty event", "1: :2", 1},
		{"empty target", "1:login:", 1},
		{"duplicate same", "1:login:2\n1:login:2", 2},
		{"duplicate different", "1:login:2\n1:login:3", 2},
		{"line number preserved", "\n1:login:2\n\ninvalid", 4},
		{"NUL", "1:lo\x00gin:2", 1},
		{"bad UTF8", string([]byte{0xff}), 0},
		{"too big", strings.Repeat("1", MaxSourceBytes+1), 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := Parse(tc.source)
			var validation *ValidationError
			if !errors.As(err, &validation) {
				t.Fatalf("want ValidationError; got %v", err)
			}
			if validation.Line != tc.line {
				t.Fatalf("line: got %d want %d", validation.Line, tc.line)
			}
		})
	}
}

func TestIteratorVisitsEveryStateExactlyOnce(t *testing.T) {
	d, err := Parse("3:z:3\n1:b:2\n1:a:3\n4:back:1")
	if err != nil {
		t.Fatal(err)
	}
	iterator := d.Iterator()
	var ids []string
	for s, ok := iterator.Next(); ok; s, ok = iterator.Next() {
		ids = append(ids, s.ID)
	}
	if !reflect.DeepEqual(ids, []string{"1", "2", "3", "4"}) {
		t.Fatalf("unexpected order %v", ids)
	}
	if _, ok := iterator.Next(); ok {
		t.Fatal("iterator restarted after exhaustion")
	}
	view := d.View()
	if view.States[0].Transitions[0].Event != "a" {
		t.Fatal("transitions not sorted")
	}
	if view.States[1].Transitions == nil || len(view.States[1].Transitions) != 0 {
		t.Fatal("terminal transitions must serialize as []")
	}
}

func TestDefinitionViewDoesNotExposeMutableGraph(t *testing.T) {
	d, _ := Parse(DefaultSource)
	v := d.View()
	v.States[0].Transitions[0].Target = "corrupted"
	v.States[0].ID = "corrupted"
	if d.View().States[0].ID != "1" || d.states["1"].transitions["login"] != "2" {
		t.Fatal("view shares mutable graph")
	}
}
