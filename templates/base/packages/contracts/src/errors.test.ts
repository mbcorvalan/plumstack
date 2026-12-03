import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ApiError, toValidationError } from "./errors.ts";

/** A small schema shaped like a real request body, so these tests don't depend on any feature. */
const SignUpInput = z.object(
  {
    name: z.string().trim().min(1, { error: "Name is required" }),
    email: z.email({ error: "Enter a valid email address" }),
  },
  { error: "Request body must be a JSON object with name and email" },
);

function validationErrorFor(body: unknown): ApiError {
  const result = SignUpInput.safeParse(body);
  if (result.success) throw new Error("expected validation to fail");
  return toValidationError(result.error);
}

describe("toValidationError", () => {
  it("lists the messages of each invalid field", () => {
    const body = validationErrorFor({ name: "", email: "nope" });

    expect(body).toEqual({
      error: {
        code: "VALIDATION_ERROR",
        message: "Some fields are invalid",
        fields: {
          name: ["Name is required"],
          email: ["Enter a valid email address"],
        },
      },
    });
  });

  it("only includes the fields that failed", () => {
    const body = validationErrorFor({ name: "Ada", email: "nope" });

    expect(Object.keys(body.error.fields ?? {})).toEqual(["email"]);
  });

  it("uses the form-level message when the body is not an object", () => {
    const body = validationErrorFor(null);

    expect(body.error.message).toMatch(/JSON object/);
    expect(body.error.fields).toEqual({});
  });

  it("produces a body that matches the ApiError schema", () => {
    const body = validationErrorFor({});

    expect(ApiError.safeParse(body).success).toBe(true);
  });
});
