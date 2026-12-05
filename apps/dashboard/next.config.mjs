const local = process.env.NODE_ENV === "development";
export default local ? {
  async rewrites() {
    return [{ source: "/api/:path*", destination: "http://127.0.0.1:8787/api/:path*" }];
  }
} : {output:"export", trailingSlash:true};
