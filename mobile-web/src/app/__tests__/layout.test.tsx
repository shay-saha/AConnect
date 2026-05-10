import RootLayout from "@/app/layout";

describe("RootLayout", () => {
  it("wraps children in html/body container", () => {
    const tree = RootLayout({ children: <div>child</div> });

    expect(tree.type).toBe("html");
    expect((tree.props.children as React.ReactElement).type).toBe("body");
  });
});
